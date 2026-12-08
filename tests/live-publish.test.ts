import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { duePeriods } from '../app/lib/schedule';
import { liveKeys } from '../app/lib/live/keys';
import { decodeInvalidation, signedOutMessage } from '../app/lib/live/protocol';
import { releaseLimits } from '../app/lib/limits';
import { authorize } from './app';
import type { LiveCoordinator } from './fixture';
import { fakeGitHub, privateKey } from './github-api';
import { repository, webhookSecret, workflowJob, workflowRun } from './payloads';
import { bundle, coordinator, deliver, listenLive, start, storage } from './runtime';

const runtimes: Miniflare[] = [];
const github = fakeGitHub();
let script: string;

beforeAll(async () => {
    script = await bundle('tests/fixture.ts');
});
afterAll(() => Promise.all(runtimes.map((runtime) => runtime.dispose())));

const monday = Date.parse('2027-03-01T09:00:00Z');
const adminOnly: string[] = [liveKeys.team, liveKeys.emailFailures, liveKeys.systemHealth, liveKeys.registeredApp, liveKeys.demoRepositories].map(
    ([head]) => head
);
const names = (...keys: readonly (readonly (string | number)[])[]) => keys.map((key) => key.join('/')).sort();
const activity = names(liveKeys.board, liveKeys.history, liveKeys.search, liveKeys.snapshot);
const quiet = { admin: [], viewer: [], other: [] };
const everyone = (...keys: string[]) => ({ admin: keys, viewer: keys, other: keys });

async function installation() {
    const runtime = start(script, {
        outboundService: (request: Request) => github.handle(request),
        durableObjects: {
            CONTROLLER: { className: 'LiveCoordinator', useSQLite: true },
            RUNNERS: { className: 'TestContainer', useSQLite: true },
        },
    });
    runtimes.push(runtime);
    const base = await runtime.ready;
    const owner = (await coordinator(runtime)) as unknown as LiveCoordinator;
    const sql = await storage(runtime, 'LiveCoordinator');
    await owner.install([repository.full_name]);
    for (const [id, role] of [
        ['ada', 'admin'],
        ['vic', 'viewer'],
        ['olly', 'viewer'],
    ] as const) {
        await owner.addMember(id, role);
    }
    await sql.exec("INSERT INTO account (id, account_id, provider_id, user_id) VALUES ('account-ada', '1', 'github', 'ada')");
    const heardByViewers: string[] = [];

    async function connect(cookie: string) {
        const messages: string[] = [];
        await listenLive(runtime, base, { Origin: base.origin, Cookie: cookie }, (data) => messages.push(data));
        return () =>
            messages.splice(0).flatMap((data) => (data === signedOutMessage ? [data] : decodeInvalidation(data)!.keys.map((key) => key.join('/'))));
    }

    const sockets = {
        admin: await connect(await owner.cookie('ada')),
        viewer: await connect(await owner.cookie('vic')),
        other: await connect(await owner.cookie('olly')),
    };

    async function heard(act: () => unknown, settleMs = 250) {
        await act();
        await Bun.sleep(settleMs);
        const found = {
            admin: [...new Set(sockets.admin())].sort(),
            viewer: [...new Set(sockets.viewer())].sort(),
            other: [...new Set(sockets.other())].sort(),
        };
        heardByViewers.push(...found.viewer, ...found.other);
        return found;
    }

    const post = (path: string) => fetch(new URL(path, base), { method: 'POST' });
    const mail = async () => (await owner.takeMail())[0];
    const link = (message: { html?: string }, path: string) => new RegExp(`href="${base.origin}${path}\\?token=([\\w.-]+)"`).exec(message.html!)![1];
    return { runtime, base, owner, sql, connect, heard, post, mail, link, heardByViewers };
}

test('team, role, time zone and sign-in changes reach only the people who may see them', async () => {
    const { base, owner, sql, connect, heard, heardByViewers } = await installation();

    expect(await heard(() => owner.invite('session-ada', 'hubot', 'viewer'))).toEqual({ ...quiet, admin: ['team'] });
    expect(await heard(() => owner.cancelInvite('session-ada', 'hubot-id'))).toEqual({ ...quiet, admin: ['team'] });
    expect(await heard(() => owner.invite('session-vic', 'hubot', 'admin'))).toEqual(quiet);
    expect(await heard(() => owner.changeRole('session-ada', 'ada', 'viewer'))).toEqual(quiet);
    expect(await heard(() => owner.saveTimezone('vic', 'Europe/Paris', false))).toEqual({ ...quiet, viewer: ['session'] });
    expect(await heard(() => owner.saveTimezone('vic', 'Asia/Tokyo', true))).toEqual(quiet);

    expect(await heard(() => owner.changeRole('session-ada', 'vic', 'admin'))).toEqual({ ...quiet, admin: ['team'], viewer: ['session', 'team'] });
    expect(await heard(() => owner.changeRole('session-ada', 'vic', 'viewer'))).toEqual({ ...quiet, admin: ['team'], viewer: ['session'] });
    heardByViewers.length = 0;

    await sql.exec("INSERT INTO invite (github_id, login, role) VALUES ('480938', 'hubot', 'viewer')");
    expect(await heard(() => authorize(base, 'hubot'))).toEqual({ ...quiet, admin: ['email-failures', 'team'] });
    const joined = (await authorize(base, 'hubot')).cookie!;
    await Bun.sleep(250);
    const own = await connect(joined);
    await heard(() => {});
    expect(await heard(() => authorize(base, 'hubot'))).toEqual({ ...quiet, admin: ['email-failures', 'team'] });
    expect([...new Set(own())]).toEqual(['session']);

    expect(await heard(() => owner.removeMember('session-ada', 'olly'))).toEqual({
        ...quiet,
        admin: ['email-failures', 'team'],
        other: [signedOutMessage],
    });
    expect(heardByViewers.filter((key) => adminOnly.includes(key))).toEqual([]);
}, 60_000);

test('email changes reach their owner, sender changes everyone, and send problems admins only', async () => {
    const { base, owner, heard, post, mail, link, heardByViewers } = await installation();
    const mine = { ...quiet, viewer: ['email-settings'] };

    expect(await heard(() => owner.saveReportAddress('vic', 'vic@example.com', base.origin))).toEqual(mine);
    expect(await heard(() => owner.saveReportSubscriptions('vic', { weekly: true, daily: false, upgrade: false }))).toEqual(mine);
    expect(await heard(() => owner.saveEmailSender('session-ada', 'runners.example', 'UTC'))).toEqual(everyone('email-settings'));
    expect(await heard(() => owner.saveEmailSender('session-vic', 'evil.example', 'UTC'))).toEqual(quiet);
    await owner.saveReportAddress('ada', 'ada@example.com', base.origin);
    await heard(() => {});
    await owner.deliveries('refused');
    expect(await heard(() => owner.sendTestEmail('session-ada', 'ada', base.origin))).toEqual(quiet);
    expect(await heard(() => owner.sendTestEmail('session-ada', 'ada', base.origin))).toEqual(everyone('email-settings'));
    await owner.takeMail();

    await heard(() => owner.saveReportAddress('vic', 'vic@example.net', base.origin));
    const verification = link(await mail(), '/email/verify');
    expect(await heard(() => post('/email/verify?token=forged'))).toEqual(quiet);
    expect(await heard(() => post(`/email/verify?token=${verification}`))).toEqual(mine);

    await owner.enabledSinceForever();
    await owner.deliveries('refused');
    const [period] = duePeriods(monday, 'UTC', 1);
    expect(period).toBeDefined();
    await owner.recordRun('seed-run', repository, workflowRun as never);
    await owner.recordJob('seed-job', repository, {
        ...workflowJob,
        status: 'completed',
        conclusion: 'success',
        created_at: new Date(period.from + 60_000).toISOString(),
        started_at: new Date(period.from + 60_000).toISOString(),
        completed_at: new Date(period.from + 120_000).toISOString(),
    } as never);
    await heard(() => {}, 1300);
    expect(await heard(() => owner.mailAt(monday))).toEqual({ ...quiet, admin: ['email-failures', 'system-health'] });

    const sent = (await owner.takeMail()).length;
    await owner.deliveries();
    await heard(() => owner.mailAt(monday + 3_600_000));
    const report = await mail();
    expect([sent, report !== undefined]).toEqual([0, true]);
    const unsubscribe = new URL(report.headers!['List-Unsubscribe'].slice(1, -1)).search;
    expect(await heard(() => post(`/email/unsubscribe${unsubscribe}`))).toEqual(mine);
    expect(heardByViewers.filter((key) => adminOnly.includes(key))).toEqual([]);
}, 60_000);

test('limits, webhooks, runner reports, alarm passes and app changes publish what they write', async () => {
    const { runtime, base, owner, sql, heard, heardByViewers } = await installation();
    const run = `run-signal/${repository.id}/42`;
    const records = `run-records/${repository.id}/42`;
    const done = {
        ...workflowJob,
        status: 'completed',
        conclusion: 'success',
        completed_at: '2026-11-30T03:57:53Z',
    };
    const webhook = (event: string, id: string, payload: object) =>
        deliver(base, event, id, { installation: { id: 1 }, repository, ...payload }, { secret: webhookSecret });

    expect(await heard(() => owner.saveLimits('session-ada', { ...releaseLimits, concurrent: 3 }))).toEqual(
        everyone(...names(liveKeys.board, liveKeys.history, liveKeys.limits, liveKeys.snapshot))
    );
    expect(await heard(() => owner.saveLimits('session-vic', releaseLimits))).toEqual(quiet);
    expect(await heard(() => webhook('workflow_job', 'job', { action: 'completed', workflow_job: done }), 1300)).toEqual(
        everyone(...[...activity, records, run].sort())
    );
    expect(await heard(() => webhook('workflow_run', 'run', { action: 'requested', workflow_run: workflowRun }), 1300)).toEqual(
        everyone(...[...activity, records, run].sort())
    );
    expect(
        await heard(
            () => webhook('workflow_job', 'hosted', { action: 'queued', workflow_job: { ...workflowJob, id: 9, labels: ['ubuntu-latest'] } }),
            1300
        )
    ).toEqual(everyone(run));
    expect(
        await heard(
            () => owner.backfill([{ repository, runs: [workflowRun as never], jobs: [{ ...workflowJob, id: 77, status: 'waiting' } as never] }]),
            1300
        )
    ).toEqual(everyone(...[...activity, run].sort()));

    await heard(() => {}, 1300);
    await owner.makeTickDue();
    expect(await heard(() => owner.tick(), 600)).toEqual(everyone('snapshot'));
    const insert = (name: string, runnerId: number) =>
        sql.exec(
            "INSERT INTO launches (name, repo_id, label, profile, launched_at, pickup_by, stop_by, runner_id) VALUES (?, ?, 'cloudflare=1/runner=lite', 'lite', ?, ?, ?, ?)",
            name,
            repository.id,
            Date.now(),
            Date.now() + 600_000,
            Date.now() + 600_000,
            runnerId
        );
    await insert('runner-a', 5);
    expect(await heard(() => owner.recordDownload('runner-a', '9.9.9', true))).toEqual(everyone('snapshot'));
    expect(await heard(() => owner.saveRunnerLog('runner-a', 'log'))).toEqual(quiet);
    expect(await heard(() => owner.exited('runner-a', 'boom'))).toEqual(everyone(...[...activity, 'runner-output'].sort()));

    await owner.idle();
    await insert('runner-b', 6);
    await sql.exec("UPDATE launches SET stop_by = 1, claimed_at = 1 WHERE name = 'runner-b'");
    await sql.exec('UPDATE jobs SET runner_id = 6 WHERE job_id = 24');
    await owner.makeTickDue();
    await heard(() => {}, 1300);
    const pass = await heard(() => owner.tick(), 1300);
    expect(pass.viewer.filter((key) => !key.startsWith('run-signal'))).toEqual([...activity, records, 'runner-output'].sort());
    expect(pass.other).toEqual(pass.viewer);
    expect(await heard(() => owner.saveRunnerLog('runner-b', 'late'))).toEqual(quiet);
    expect(await heard(() => owner.saveRunnerLog('runner-b', 'final tail', true))).toEqual(everyone('runner-output'));
    await sql.exec("UPDATE launches SET stop_reason = 'completed', log = NULL WHERE name = 'runner-b'");
    expect(await heard(() => owner.saveRunnerLog('runner-b', 'completed tail', true))).toEqual(quiet);
    expect(await sql.exec("SELECT log FROM launches WHERE name = 'runner-b'")).toEqual([{ log: null }]);

    await sql.exec('UPDATE app SET installation_id = 99, private_key = ?', privateKey('pkcs8'));
    await heard(() => {}, 1300);
    const app = (...own: string[]) => ({
        admin: [...own, 'app-access', 'app-deleted', 'demo-repositories', 'registered-app', 'snapshot'].sort(),
        viewer: [...own, 'app-access', 'app-deleted', 'snapshot'].sort(),
        other: [...own, 'app-access', 'app-deleted', 'snapshot'].sort(),
    });
    expect(await heard(() => owner.refreshInstallation(99), 600)).toEqual(app('board', 'history', 'search'));
    expect(await heard(() => webhook('installation', 'perms', { action: 'new_permissions_accepted', installation: { id: 99 } }))).toEqual({
        admin: ['app-access', 'demo-repositories'],
        viewer: ['app-access'],
        other: ['app-access'],
    });
    expect(await heard(() => webhook('installation', 'gone', { action: 'deleted', installation: { id: 99 } }))).toEqual(app());

    github.state.deleted = true;
    const state = (await owner.createState('session-ada', 'register'))!;
    expect(await heard(() => owner.registerApp('session-ada', 'good-code', state), 600)).toEqual(app());
    expect(heardByViewers.filter((key) => adminOnly.includes(key))).toEqual([]);
    expect(runtime).toBeDefined();
}, 90_000);
