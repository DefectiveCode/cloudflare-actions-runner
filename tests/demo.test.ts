import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { demoWorkflowPath } from '../app/lib/demo';
import { parseLabel } from '../app/lib/cloudflare';
import { authorize, buildApp, call, claim, deploy } from './app';
import { fakeGitHub } from './github-api';
import { repository } from './payloads';

let runtime: Miniflare;
let base: URL;
let admin: string;
const github = fakeGitHub();

const server = (name: string, method: 'GET' | 'POST', cookie: string, data?: unknown) => call(base, name, method, { Cookie: cookie }, data);
const run = async () => (await server('runDemo', 'POST', admin, { repoId: repository.id })).text();
const dispatches = () => github.calls.filter(({ call }) => call.includes('/dispatches'));

beforeAll(async () => {
    await buildApp();
    runtime = deploy({ outboundService: (request: Request) => github.handle(request) });
    ({ base, cookie: admin } = await claim(runtime));
    const state = (await (await server('startInstallation', 'POST', admin)).text()).match(/state=([0-9a-f]{64})/)![1];
    await fetch(new URL(`/github/installed?installation_id=99&state=${state}`, base), { redirect: 'manual', headers: { Cookie: admin } });
}, 180_000);
afterAll(() => runtime.dispose());

test('an admin is offered the repositories that have the demo and dispatches it on the default branch', async () => {
    expect(await (await server('getDemoRepositories', 'GET', admin)).text()).toContain(repository.full_name);
    const started = await run();
    expect(started).toContain('started');
    expect(started).toContain(`https://github.com/${repository.full_name}/actions/runs/4242`);
    expect(dispatches()).toEqual([
        {
            call: `POST /repos/${repository.full_name}/actions/workflows/defective-runners-demo.yml/dispatches`,
            body: { ref: 'main', return_run_details: true },
        },
    ]);
}, 60_000);

test('only a repository this installation has on record can be dispatched', async () => {
    const before = dispatches().length;
    expect(await (await server('runDemo', 'POST', admin, { repoId: repository.id + 1 })).text()).toContain('missing');
    expect(dispatches()).toHaveLength(before);
}, 60_000);

test('a viewer can neither list nor start the demo', async () => {
    await server('inviteMember', 'POST', admin, { login: 'hubot', role: 'viewer' });
    const viewer = (await authorize(base, 'hubot')).cookie!;
    const before = dispatches().length;
    expect((await server('getDemoRepositories', 'GET', viewer)).status).toBe(403);
    expect((await server('runDemo', 'POST', viewer, { repoId: repository.id })).status).toBe(403);
    expect(dispatches()).toHaveLength(before);
}, 60_000);

test('a copy without the workflow is not offered, and dispatching it reports it missing', async () => {
    github.state.demoMissing = true;
    github.state.dispatch = 404;
    expect(await (await server('getDemoRepositories', 'GET', admin)).text()).not.toContain(repository.full_name);
    expect(await run()).toContain('missing');
}, 60_000);

test('a refused permission links to where it is granted', async () => {
    github.state.dispatch = 403;
    github.state.requested = { permissions: { actions: 'write' }, events: [] };
    github.state.granted = { permissions: { actions: 'read' }, events: [] };
    const pending = await run();
    expect(pending).toContain('forbidden');
    expect(pending).toContain('https://github.com/organizations/DefectiveCode/settings/installations/99');
    github.state.requested = { permissions: { actions: 'read' }, events: [] };
    expect(await run()).toContain('/settings/apps/runner-test/permissions');
}, 60_000);

test('every job in the shipped demo asks for a runner this installation accepts', async () => {
    const workflow = Bun.YAML.parse(await Bun.file(demoWorkflowPath).text()) as { jobs: Record<string, { 'runs-on': string }> };
    const jobs = Object.values(workflow.jobs);
    expect(jobs).toHaveLength(2);
    for (const job of jobs) expect(parseLabel(job['runs-on'].replace('${{ github.run_id }}', '42'))?.profile).toBe('basic');
});
