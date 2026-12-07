import { afterEach, expect, spyOn, test } from 'bun:test';
import { connectGitHub } from '../app/server/github';
import { fakeGitHub, privateKey } from './github-api';
import { repository, workflowJob } from './payloads';

let fetched: ReturnType<typeof spyOn> | undefined;

afterEach(() => fetched?.mockRestore());

function client() {
    const github = fakeGitHub();
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) => {
        const response = await github.handle(new Request(input, init));
        return Object.defineProperty(response, 'url', { value: input });
    }) as typeof fetch);
    return { github, ...connectGitHub({ appId: 7, privateKey: privateKey('pkcs8'), installationId: 99 }) };
}

const target = { owner: 'DefectiveCode', repo: 'cloudflare-actions-runner' };

test('a just-in-time runner is registered on the repository in the default group', async () => {
    const { github, connected, jitConfig } = client();
    expect(connected).toBe(true);
    expect(await jitConfig({ ...target, name: 'runner-a', labels: workflowJob.labels })).toEqual({ runnerId: 31, encodedJitConfig: 'encoded-jit' });
    expect(github.calls).toContainEqual({
        call: `POST /repos/${repository.full_name}/actions/runners/generate-jitconfig`,
        body: { name: 'runner-a', labels: workflowJob.labels, runner_group_id: 1 },
    });
});

test('queued jobs come from the queued and running runs of every installed repository', async () => {
    const { github, queuedJobs } = client();
    expect((await queuedJobs()) as unknown).toEqual([
        {
            repository: { id: repository.id, full_name: repository.full_name },
            runs: [5, 6].map((id) => ({ id, run_attempt: 1, head_repository: { id: repository.id }, pull_requests: [] })),
            jobs: [
                { ...workflowJob, id: 501, run_id: 5 },
                { ...workflowJob, id: 601, run_id: 6 },
            ],
        },
    ]);
    expect(github.calls.map(({ call }) => call).filter((call) => call.includes('/actions/'))).toEqual([
        `GET /repos/${repository.full_name}/actions/runs?status=queued&per_page=100`,
        `GET /repos/${repository.full_name}/actions/runs/5/jobs?per_page=100`,
        `GET /repos/${repository.full_name}/actions/runs?status=in_progress&per_page=100`,
        `GET /repos/${repository.full_name}/actions/runs/6/jobs?per_page=100`,
    ]);
});

test('a failing repository is skipped, the others are kept, and one pass shares its request budget', async () => {
    const { github, queuedJobs } = client();
    github.installed.push({ id: 5, full_name: 'DefectiveCode/broken' });
    github.state.failing = 'DefectiveCode/broken';
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    expect((await queuedJobs()).map(({ repository: found }) => found.full_name)).toEqual([repository.full_name]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();

    github.state.failing = undefined;
    github.installed.push(...Array.from({ length: 40 }, (_, index) => ({ id: 100 + index, full_name: `DefectiveCode/extra-${index}` })));
    github.calls.length = 0;
    await queuedJobs();
    expect(github.calls.filter(({ call }) => call.includes('/actions/runs'))).toHaveLength(50);
});

test('a missing runner is absent, and any other refusal is thrown', async () => {
    const { deleteRunner } = client();
    expect(await deleteRunner({ ...target, runnerId: 1 })).toBe('deleted');
    expect(await deleteRunner({ ...target, runnerId: 404 })).toBe('absent');
    expect(
        await deleteRunner({ ...target, runnerId: 422 }).then(
            () => 'resolved',
            ({ status }) => status
        )
    ).toBe(422);
});

test('the installation is deleted with the app token, and one already gone is absent', async () => {
    const { github, uninstall } = client();
    expect(await uninstall()).toBe('deleted');
    expect(await uninstall()).toBe('absent');
    expect(github.calls.map(({ call }) => call)).toEqual(['DELETE /app/installations/99', 'DELETE /app/installations/99']);
});

test('app access separates granted, awaiting acceptance and never requested', async () => {
    const { github, access } = client();
    github.state.requested = {
        permissions: { administration: 'write', actions: 'read', contents: 'read', metadata: 'read' },
        events: ['workflow_job'],
    };
    github.state.granted = { permissions: { administration: 'write', actions: 'write', metadata: 'read' }, events: ['workflow_job'] };
    const { checks, installationUrl } = await access();
    expect(installationUrl).toBe('https://github.com/organizations/DefectiveCode/settings/installations/99');
    expect(checks.map(({ name, state }) => [name, state])).toEqual([
        ['Administration', 'ok'],
        ['Checks', 'missing'],
        ['Actions', 'ok'],
        ['Contents', 'pending'],
        ['Members', 'missing'],
        ['Metadata', 'ok'],
        ['Workflow job events', 'ok'],
        ['Workflow run events', 'missing'],
    ]);
    github.state.granted = { permissions: { administration: 'read' }, events: [] };
    expect((await access()).checks[0]).toMatchObject({
        key: 'administration',
        name: 'Administration',
        needs: 'write',
        has: 'read',
        state: 'pending',
    });
});

test('a check run is created, then updated, and only a missing permission is reported as refused', async () => {
    const { github, publishCheck } = client();
    const request = {
        ...target,
        checkRunId: undefined,
        headSha: 'abc123',
        name: 'Defective Runners',
        details_url: 'https://runners.example/runs/1/42',
        external_id: '1:42',
        status: 'queued' as const,
        output: { title: '1 job on Cloudflare', summary: 'summary' },
    };
    expect(await publishCheck(request)).toBe(88);
    expect(await publishCheck({ ...request, checkRunId: 88, status: 'completed', conclusion: 'success' })).toBe(88);
    const [created, updated] = github.calls.filter(({ call }) => call.includes('check-runs'));
    expect(created).toMatchObject({ call: `POST /repos/${repository.full_name}/check-runs`, body: { head_sha: 'abc123', status: 'queued' } });
    expect(updated).toMatchObject({ call: `PATCH /repos/${repository.full_name}/check-runs/88`, body: { conclusion: 'success' } });
    github.state.checks = 403;
    expect(await publishCheck(request)).toBeUndefined();
    github.state.checks = 429;
    expect(await publishCheck(request).catch((error) => error.status)).toBe(429);
});

test('an existing check is only ever updated, with or without its status', async () => {
    const { github, publishCheck } = client();
    const update = {
        owner: 'DefectiveCode',
        repo: 'cloudflare-actions-runner',
        checkRunId: 88,
        headSha: 'abc123',
        name: 'Defective Runners',
        details_url: 'https://runners.example/runs/1/2',
        external_id: '1:abc123',
        status: 'in_progress' as const,
        output: { title: 'Running again', summary: 'summary' },
    };
    const sent = () => github.calls.filter(({ call }) => call.includes('check-runs'));
    github.state.checkRejects = 'status';
    expect(await publishCheck(update)).toBe(88);
    const [refused, retried] = sent();
    expect(refused.body).toMatchObject({ status: 'in_progress' });
    expect(retried).toMatchObject({ call: `PATCH /repos/${repository.full_name}/check-runs/88`, body: { output: update.output } });
    expect(retried.body).not.toHaveProperty('status');
    github.state.checkRejects = 'everything';
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    expect(await publishCheck(update)).toBe(88);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(sent()).toHaveLength(4);
    logged.mockRestore();
    expect(sent().filter(({ call }) => call.startsWith('POST'))).toEqual([]);
});

test('webhook deliveries are paged back to the last check with the app token, and one can be sent again', async () => {
    const { github, webhookDeliveries, redeliver } = client();
    const { deliveries, next } = await webhookDeliveries(Date.parse('2026-12-02T12:00:00Z'));
    expect([deliveries.map(({ id }) => id), next]).toEqual([[30, 29], undefined]);
    await redeliver(29);
    expect(github.calls.map(({ call }) => call)).toEqual([
        'GET /app/hook/deliveries?per_page=100',
        'GET /app/hook/deliveries?per_page=100&cursor=1',
        'POST /app/hook/deliveries/29/attempts',
    ]);
});

test('a delivery scan stops at twenty pages and says where to resume', async () => {
    const { github, webhookDeliveries } = client();
    github.state.deliveryPages = 25;
    const warned = spyOn(console, 'warn').mockImplementation(() => {});
    expect((await webhookDeliveries(0)).next).toBe('20');
    expect((await webhookDeliveries(0, '20')).next).toBeUndefined();
    expect(github.calls.at(-1)!.call).toBe('GET /app/hook/deliveries?per_page=100&cursor=24');
    warned.mockRestore();
});

test('organization membership separates members from everyone else, and a redirect to public members is never followed', async () => {
    const { github, organizationMembership } = client();
    github.state.organizationMembers = ['hubot'];
    expect(await organizationMembership('DefectiveCode', 'hubot')).toBe('member');
    expect(await organizationMembership('DefectiveCode', 'octocat')).toBe('not_member');
    github.state.membersDenied = true;
    expect(await organizationMembership('DefectiveCode', 'hubot')).toBe('unknown');
    expect(github.calls.filter(({ call }) => call.includes('public_members'))).toEqual([]);
    expect(github.calls.filter(({ call }) => call.includes('/orgs/DefectiveCode/members/'))).toHaveLength(3);
});
