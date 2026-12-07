import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { runnerLabel } from '../app/lib/cloudflare';
import { duePeriods } from '../app/lib/schedule';
import { renderReport } from '../app/server/email-templates';
import { periodJobs, periodValues, recordsSql } from '../app/server/queries';
import type { MailCoordinator } from './fixture';
import { repository, workflowJob, workflowRun } from './payloads';
import { bundle, coordinator, start, storage } from './runtime';

const origin = 'https://runners.example';
const day = 86_400_000;
const monday = Date.parse('2027-03-01T00:00:00Z');
const mondayMorning = monday + 9 * 3_600_000;

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        durableObjects: { CONTROLLER: { className: 'MailCoordinator', useSQLite: true } },
        outboundService: () => new Response(null, { status: 404 }),
    });
    await runtime.ready;
});

afterAll(() => runtime.dispose());

const tokenIn = (message: { html?: string }, path: string) => new RegExp(`href="${origin}${path}\\?token=([\\w.-]+)"`).exec(message.html!)![1];

async function mailbox(name: string) {
    const get = async () => (await coordinator(runtime, name)) as unknown as MailCoordinator;
    const owner = await get();
    await owner.addMember('ada', 'admin');
    const sql = await storage(runtime, 'MailCoordinator', name);
    const ledger = () => sql.exec('SELECT type, period, user_id, status, attempts FROM email_sends ORDER BY type, period, user_id');
    const enable = async () => {
        await owner.saveEmailSender('session-ada', 'runners.example', 'UTC');
        await owner.saveReportAddress('ada', 'ada@example.com', origin);
        expect(await owner.sendTestEmail('session-ada', 'ada', origin)).toBeNull();
        const [message] = await owner.takeMail();
        await owner.confirmEmail(tokenIn(message, '/email/verify'));
        await owner.enabledSinceForever();
    };
    const subscribe = async (id: string, role: 'admin' | 'viewer', subscriptions = { weekly: true, daily: false, upgrade: true }) => {
        await owner.addMember(id, role);
        await owner.saveReportAddress(id, `${id}@example.com`, origin);
        const [message] = await owner.takeMail();
        await owner.confirmEmail(tokenIn(message, '/email/verify'));
        await owner.saveReportSubscriptions(id, subscriptions);
    };
    const recipients = async () => (await owner.takeMail()).map(({ to }) => to).sort();
    return { owner, sql, ledger, enable, subscribe, recipients, get };
}

function seeder(owner: MailCoordinator, windowStart: number) {
    const at = (offset: number) => new Date(windowStart + offset * 60_000).toISOString();
    let next = 0;
    return async (sha: string, file: string | null, name: string, conclusion: string, start: number, minutes = 5) => {
        const id = ++next;
        const path = `.github/workflows/${file}.yml@refs/heads/main`;
        if (file) await owner.recordRun(`run-${id}`, repository, { ...workflowRun, id, head_sha: sha, path } as never);
        await owner.recordJob(`job-${id}`, repository, {
            ...workflowJob,
            id,
            run_id: id,
            head_sha: sha,
            workflow_name: 'CI',
            name,
            labels: [runnerLabel(id, 'standard-2')],
            status: 'completed',
            conclusion,
            created_at: at(start),
            started_at: at(start),
            completed_at: at(start + minutes),
            runner_id: id,
        } as never);
        return id;
    };
}

test('reports are due at 08:00 local time and cover whole local days across daylight saving changes', () => {
    const due = (iso: string, enabledAt = 0) =>
        duePeriods(Date.parse(iso), 'America/New_York', enabledAt).map(({ type, period, from, to, previous }) => ({
            type,
            period,
            hours: (to - from) / 3_600_000,
            previousHours: (from - previous) / 3_600_000,
            ends: new Date(to).toISOString(),
        }));

    expect(due('2027-03-15T11:59:00Z')).toEqual([]);
    expect(due('2027-03-15T12:00:00Z')).toEqual([
        { type: 'daily', period: '2027-03-15', hours: 23, previousHours: 24, ends: '2027-03-15T04:00:00.000Z' },
        { type: 'weekly', period: '2027-03-15', hours: 167, previousHours: 168, ends: '2027-03-15T04:00:00.000Z' },
    ]);
    expect(due('2027-11-08T12:59:00Z')).toEqual([]);
    expect(due('2027-11-08T13:00:00Z').map(({ type, hours }) => [type, hours])).toEqual([
        ['daily', 25],
        ['weekly', 169],
    ]);
    expect(due('2027-11-09T13:00:00Z').map(({ type }) => type)).toEqual(['daily']);
    expect(due('2027-03-15T18:00:00Z', Date.parse('2027-03-15T14:00:00Z'))).toEqual([]);
});

test('untrusted names are escaped in the HTML and cannot break the subject', async () => {
    const hostile = '<img src=x onerror=alert(1)>\r\nBcc: victim@example.com';
    const totals = { run: 1, succeeded: 0, failed: 1, failedAttempts: 1, canceled: 0, problems: 0, cost: 0, successRate: 0, reruns: 0, recovered: 0 };
    const job = { repoId: 1, runId: 2, repository: 'acme/widgets', workflow: hostile, job: hostile, ref: hostile };
    const { html } = await renderReport({
        origin,
        unsubscribeUrl: `${origin}/email/unsubscribe?token=t`,
        type: 'weekly',
        window: { previous: monday - 14 * day, from: monday - 7 * day, to: monday },
        timeZone: 'UTC',
        organization: 'acme',
        report: {
            current: totals,
            previous: totals,
            empty: false,
            failures: [{ ...job, count: 1 }],
            problems: [],
            slowest: [],
            recovered: [job],
        },
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain(`href="${origin}/runs/1/2"`);

    const { owner, enable } = await mailbox('subjects');
    await enable();
    const sql = await storage(runtime, 'MailCoordinator', 'subjects');
    await sql.exec(
        "INSERT INTO app (id, app_id, slug, owner, client_id, client_secret, private_key, webhook_secret) VALUES (1, 1, 'a', ?, 'c', 's', 'k', 'w')",
        'acme\r\nBcc: victim@example.com'
    );
    await owner.mailAt(mondayMorning);
    const [report] = await owner.takeMail();
    expect(report.subject).toBe('acme Bcc: victim@example.com weekly runner report: 22 Feb to 28 Feb');
});

test('the report counts each logical job by its latest attempt, and cost and re-run signals by every attempt', async () => {
    const { owner, sql } = await mailbox('numbers');
    const at = (offset: number) => new Date(monday - 7 * day + offset * 60_000).toISOString();
    let next = 0;
    const job = async (run: number, name: string, conclusion: string, start: number, minutes: number, attempt = 1, title = 'Fix upload') => {
        const id = ++next;
        await sql.exec(
            "INSERT INTO launches (name, repo_id, label, profile, runner_id, launched_at, pickup_by, stop_by, stopped_at, stop_reason) VALUES (?, ?, 'l', 'standard-2', ?, ?, 0, 0, ?, 'completed')",
            `runner-${id}`,
            repository.id,
            id,
            Date.parse(at(start)),
            Date.parse(at(start + minutes))
        );
        await owner.recordRun(`run-${id}`, repository, { ...workflowRun, id: run, run_attempt: attempt, display_title: title } as never);
        await owner.recordJob(`job-${id}`, repository, {
            ...workflowJob,
            id,
            run_id: run,
            run_attempt: attempt,
            workflow_name: 'CI',
            name,
            labels: [runnerLabel(run, 'standard-2')],
            status: 'completed',
            conclusion,
            created_at: at(start),
            started_at: at(start),
            completed_at: at(start + minutes),
            runner_id: id,
        } as never);
    };
    await job(1, 'test', 'failure', 10, 2);
    await job(1, 'lint', 'success', 10, 4);
    await job(1, 'test', 'success', 30, 2, 2);
    await job(2, 'test', 'failure', 60, 6);
    await job(2, 'test', 'failure', 90, 6, 2);
    await job(3, 'deploy', 'cancelled', 120, 1);
    await job(4, 'lint', 'success', -2000, 2);
    await sql.exec(
        "INSERT INTO launches (name, repo_id, label, profile, runner_id, launched_at, pickup_by, stop_by, stopped_at, stop_reason) VALUES ('unclaimed', ?, 'l', 'lite', NULL, ?, 0, 0, ?, 'unclaimed_timeout')",
        repository.id,
        Date.parse(at(200)),
        Date.parse(at(205))
    );

    const report = await owner.report({ previous: monday - 14 * day, from: monday - 7 * day, to: monday });

    expect(report.current).toMatchObject({
        run: 4,
        succeeded: 2,
        failed: 1,
        failedAttempts: 3,
        canceled: 1,
        problems: 1,
        successRate: 2 / 3,
        reruns: 2,
        recovered: 1,
    });
    const perSecond = 1 * 0.00002 + 6 * 0.0000025 + 12 * 0.00000007;
    const lite = (1 / 16) * 0.00002 + 0.25 * 0.0000025 + 2 * 0.00000007;
    expect(report.current.cost).toBeCloseTo(21 * 60 * perSecond + 5 * 60 * lite, 6);
    expect(report.previous).toMatchObject({ run: 1, succeeded: 1, failed: 0, successRate: 1, reruns: 0, recovered: 0 });
    expect(report.failures.map(({ job, runId, count }) => [job, runId, count])).toEqual([['test', 2, 1]]);
    expect(report.recovered.map(({ job, runId }) => [job, runId])).toEqual([['test', 1]]);
    expect(report.problems).toEqual([{ label: 'Never claimed', count: 1 }]);
    expect(report.slowest.map(({ workflow, runs, seconds, previousSeconds }) => ({ workflow, runs, seconds, previousSeconds }))).toEqual([
        { workflow: 'CI', runs: 3, seconds: 240, previousSeconds: 120 },
    ]);
});

test('a failure followed by a pass in another run of the same commit is a recovery in the period the pass fell', async () => {
    const { owner } = await mailbox('flaky');
    const job = seeder(owner, monday - 7 * day);
    const week = 7 * 24 * 60;
    await job('aaa', 'ci', 'e2e', 'failure', -3000);
    const recovery = await job('aaa', 'ci', 'e2e', 'success', 100);
    await job('bbb', 'ci', 'e2e', 'failure', 200);
    await job('ccc', 'ci', 'e2e', 'success', 300);
    await job('ddd', 'ci', 'e2e', 'failure', 400);
    await job('ddd', 'nightly', 'e2e', 'success', 500);
    await job('eee', 'ci', 'e2e', 'success', 600);
    await job('eee', 'ci', 'e2e', 'failure', 700);
    await job('fff', 'ci', 'e2e', 'failure', -2000);
    const straddling = await job('fff', 'ci', 'e2e', 'success', -5, 10);
    await job('ggg', 'ci', 'e2e', 'failure', 800);
    await job('ggg', 'ci', 'e2e', 'success', week - 5);
    await job('hhh', null, 'e2e', 'failure', 900);
    await job('hhh', null, 'e2e', 'success', 1000);

    const report = await owner.report({ previous: monday - 14 * day, from: monday - 7 * day, to: monday });
    expect([report.current.recovered, report.previous.recovered]).toEqual([2, 0]);
    expect(report.recovered.map(({ runId }) => runId).sort((a, b) => a - b)).toEqual([recovery, straddling]);
});

test('the report period is selected through the launch-time and queue-time indexes', async () => {
    await mailbox('plan');
    const sql = await storage(runtime, 'MailCoordinator', 'plan');
    const plan = await sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${recordsSql(periodJobs)}`, ...periodValues(1, 2));
    const details = plan.map(({ detail }) => detail);
    console.log(details.join('\n'));

    expect(details.filter((detail) => /^SCAN (jobs|launches)\b/.test(detail))).toEqual([]);
    expect(details.join(' ')).toContain('launches_launched_at');
    expect(details.join(' ')).toContain('jobs_status_queued_at');
});

test('email stays off until a test send succeeds, and only the emailed link confirms an address', async () => {
    const { owner } = await mailbox('verify');
    await owner.addMember('vic', 'viewer');
    expect(await owner.emailSettings('vic')).toMatchObject({ enabled: false, address: null, suggested: 'public-vic@example.com' });
    expect(await owner.sendTestEmail('session-vic', 'vic', origin)).toBe('Only an admin can do that.');
    expect(await owner.saveEmailSender('session-vic', 'x.example', 'UTC')).toBe('not_admin');

    await owner.saveEmailSender('session-ada', 'runners.example', 'America/New_York');
    await owner.saveReportAddress('ada', 'ada@example.com', origin);
    expect(await owner.takeMail()).toEqual([]);
    await owner.deliveries('unonboarded');
    expect(await owner.sendTestEmail('session-ada', 'ada', origin)).toBe(
        "The test email was not sent. This domain isn't set up for sending in this Cloudflare account."
    );
    await owner.deliveries('refused');
    expect(await owner.sendTestEmail('session-ada', 'ada', origin)).toBe('The test email was not sent. E_DAILY_LIMIT_EXCEEDED: Quota reached');
    expect(await owner.emailSettings('ada')).toMatchObject({ enabled: false, subscriptions: { weekly: false } });

    expect(await owner.sendTestEmail('session-ada', 'ada', origin)).toBeNull();
    const [welcome] = await owner.takeMail();
    expect(welcome).toMatchObject({ to: 'ada@example.com', from: { email: 'runners@runners.example', name: 'Defective Runners' } });
    expect(await owner.emailSettings('ada')).toMatchObject({ enabled: true, verified: false, subscriptions: { weekly: true, daily: false } });

    await owner.saveReportAddress('vic', 'first@example.com', origin);
    const stale = tokenIn((await owner.takeMail())[0], '/email/verify');
    await owner.saveReportAddress('vic', 'vic@example.com', origin);
    const fresh = tokenIn((await owner.takeMail())[0], '/email/verify');
    expect(await owner.confirmEmail(stale)).toBeNull();
    expect(await owner.confirmEmail(`${fresh.slice(0, -4)}aaaa`)).toBeNull();
    expect(await owner.unsubscribeEmail(fresh)).toBe(false);
    expect((await owner.emailSettings('vic')).verified).toBe(false);
    expect(await owner.emailLink('verify', fresh)).toEqual({ address: 'vic@example.com' });
    expect((await owner.emailSettings('vic')).verified).toBe(false);
    expect(await owner.confirmEmail(fresh)).toEqual({ address: 'vic@example.com' });
    expect(await owner.emailSettings('vic')).toMatchObject({ verified: true, subscriptions: { weekly: false, daily: false } });

    await owner.saveReportAddress('vic', 'other@example.com', origin);
    expect((await owner.emailSettings('vic')).verified).toBe(false);
    await owner.saveEmailSender('session-ada', 'new.runners.example', 'UTC');
    expect((await owner.emailSettings('ada')).enabled).toBe(false);

    await owner.storeLegacySender('reports@mail.example');
    await owner.recreate().catch(() => {});
    const restarted = (await coordinator(runtime, 'verify')) as unknown as MailCoordinator;
    expect(await restarted.storedSender()).toEqual({
        domain: 'mail.example',
        timeZone: 'UTC',
        enabledAt: 1,
        introduced: true,
        origin: 'https://runners.example',
    });
    expect(await restarted.emailSettings('ada')).toMatchObject({ domain: 'mail.example', enabled: true });
}, 30_000);

test('links belong to the address selection they were issued for, and confirmation emails are rate limited', async () => {
    const { owner, enable, subscribe } = await mailbox('bound');
    await enable();
    await subscribe('vic', 'viewer');
    await owner.mailAt(mondayMorning);
    const unsubscribe = tokenIn(
        (await owner.takeMail()).find(({ to }) => to === 'vic@example.com')!,
        '/email/unsubscribe'
    );

    await owner.saveReportAddress('vic', 'other@example.com', origin);
    await owner.takeMail();
    expect(await owner.emailLink('unsubscribe', unsubscribe)).toBeNull();
    expect(await owner.unsubscribeEmail(unsubscribe)).toBe(false);
    await owner.saveReportAddress('vic', 'vic@example.com', origin);
    await owner.takeMail();
    expect(await owner.emailLink('unsubscribe', unsubscribe)).toEqual({ type: 'weekly' });

    await owner.addMember('pat', 'viewer');
    const select = async (address: string) => {
        await owner.saveReportAddress('pat', address, origin);
        return tokenIn((await owner.takeMail())[0], '/email/verify');
    };
    const first = await select('pat@example.com');
    const resent = await select('pat@example.com');
    await select('elsewhere@example.com');
    const again = await select('pat@example.com');
    expect(await owner.confirmEmail(first)).toBeNull();
    expect(await owner.confirmEmail(resent)).toBeNull();
    expect(await owner.confirmEmail(again)).toEqual({ address: 'pat@example.com' });

    await select('target@example.com');
    expect(await owner.saveReportAddress('pat', 'target@example.com', origin)).toBe('Too many attempts. Try again in 15 minutes.');
    expect(await owner.takeMail()).toEqual([]);
});

test('resending sends a link for the stored address without writing it, shares the per-user limit, and does nothing once confirmed', async () => {
    const { owner, enable } = await mailbox('resend');
    await enable();
    await owner.addMember('vic', 'viewer');
    expect(await owner.resendReportConfirmation('vic', origin)).toBeNull();
    expect(await owner.takeMail()).toEqual([]);

    await owner.saveReportAddress('vic', 'vic@example.com', origin);
    await owner.takeMail();
    expect(await owner.resendReportConfirmation('vic', origin)).toBeNull();
    const [mail] = await owner.takeMail();
    expect(mail.to).toBe('vic@example.com');
    expect(await owner.emailSettings('vic')).toMatchObject({ address: 'vic@example.com', verified: false });

    for (const _ of [1, 2]) expect(await owner.resendReportConfirmation('vic', origin)).toBeNull();
    await owner.takeMail();
    expect(await owner.resendReportConfirmation('vic', origin)).toBe('Too many attempts. Try again in 15 minutes.');
    expect(await owner.takeMail()).toEqual([]);

    await owner.confirmEmail(tokenIn(mail, '/email/verify'));
    expect((await owner.emailSettings('vic')).verified).toBe(true);
    await owner.addMember('pat', 'viewer');
    await owner.saveReportAddress('pat', 'pat@example.com', origin);
    await owner.confirmEmail(tokenIn((await owner.takeMail())[0], '/email/verify'));
    expect(await owner.resendReportConfirmation('pat', origin)).toBeNull();
    expect(await owner.takeMail()).toEqual([]);
});

test('opening an emailed link changes nothing; submitting it does, without a session', async () => {
    const { owner, enable } = await mailbox('installation');
    await enable();
    await owner.addMember('vic', 'viewer');
    await owner.saveReportAddress('vic', 'vic@example.com', origin);
    const token = tokenIn((await owner.takeMail())[0], '/email/verify');
    const base = await runtime.ready;
    const open = async (path: string, init?: RequestInit) => {
        const response = await fetch(new URL(path, base), init);
        return [response.status, await response.text()] as const;
    };

    const [asked, question] = await open(`/email/verify?token=${token}`);
    expect([asked, question.includes('vic@example.com'), question.includes('<form method="post">')]).toEqual([200, true, true]);
    expect((await owner.emailSettings('vic')).verified).toBe(false);
    expect((await open(`/email/verify?token=${token}`, { method: 'POST' }))[0]).toBe(200);
    expect((await owner.emailSettings('vic')).verified).toBe(true);

    await owner.saveReportSubscriptions('vic', { weekly: true, daily: false, upgrade: true });
    await owner.mailAt(mondayMorning);
    const mine = (await owner.takeMail()).find(({ to }) => to === 'vic@example.com')!;
    const unsubscribe = `/email/unsubscribe?token=${tokenIn(mine, '/email/unsubscribe')}`;
    const [shown, asking] = await open(unsubscribe);
    expect([shown, asking.includes('Weekly report'), asking.includes('vic@example.com')]).toEqual([200, true, false]);
    expect((await owner.emailSettings('vic')).subscriptions.weekly).toBe(true);
    expect((await open(unsubscribe, { method: 'POST', body: new URLSearchParams('List-Unsubscribe=One-Click') }))[0]).toBe(200);
    expect((await owner.emailSettings('vic')).subscriptions.weekly).toBe(false);
});

test('only verified, subscribed, current members get mail, and one-click unsubscribe stops it', async () => {
    const { owner, enable, subscribe, recipients, sql } = await mailbox('audience');
    await enable();
    await subscribe('vic', 'viewer');
    await subscribe('gone', 'viewer');
    await subscribe('quiet', 'viewer', { weekly: false, daily: false, upgrade: true });
    await owner.addMember('typed', 'viewer');
    await owner.saveReportAddress('typed', 'typed@example.com', origin);
    await owner.saveReportSubscriptions('typed', { weekly: true, daily: true, upgrade: true });
    await owner.takeMail();
    expect(await owner.removeMember('session-ada', 'gone')).toBeNull();

    await owner.mailAt(mondayMorning);
    const sent = await owner.takeMail();
    expect(sent.map(({ to }) => to).sort()).toEqual(['ada@example.com', 'vic@example.com']);
    expect(await sql.exec("SELECT 1 FROM email_recipients WHERE user_id = 'gone'")).toEqual([]);

    const mine = sent.find(({ to }) => to === 'vic@example.com')!;
    const token = tokenIn(mine, '/email/unsubscribe');
    expect(mine.headers).toEqual({
        'Auto-Submitted': 'auto-generated',
        'List-Unsubscribe': `<${origin}/email/unsubscribe?token=${token}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(await owner.emailLink('unsubscribe', token)).toEqual({ type: 'weekly' });
    expect((await owner.emailSettings('vic')).subscriptions.weekly).toBe(true);
    expect(await owner.unsubscribeEmail(token)).toBe(true);

    await owner.mailAt(mondayMorning + 7 * day);
    expect(await recipients()).toEqual(['ada@example.com']);
});

test('a change made while a report is being prepared stops it before it reaches the binding', async () => {
    for (const change of ['removed', 'unsubscribed', 'unconfirmed', 'readdressed', 'sender'] as const) {
        const { owner, enable, subscribe, recipients, ledger } = await mailbox(`late-${change}`);
        await enable();
        await subscribe('vic', 'viewer');
        await owner.interruptPreparation('vic', change);
        await owner.mailAt(mondayMorning);

        expect([change, await recipients()]).toEqual([change, ['ada@example.com']]);
        expect([change, (await ledger()).map(({ user_id }) => user_id)]).toEqual([change, ['ada']]);
    }
}, 30_000);

test('a delivery overtaken while preparing neither erases nor replaces the other row', async () => {
    const { owner, enable, ledger, recipients } = await mailbox('overtaken');
    await enable();
    await owner.saveReportSubscriptions('ada', { weekly: false, daily: true, upgrade: true });
    const tuesday = mondayMorning + day;
    await owner.overtakePreparation('ada', 'sent', 'finishes');
    await owner.mailAt(tuesday);
    await owner.overtakePreparation('ada', 'sending', 'fails');
    await owner.mailAt(tuesday + day);

    expect((await ledger()).map(({ period, status, attempts }) => [period, status, attempts])).toEqual([
        ['2027-03-02', 'sent', 1],
        ['2027-03-03', 'sending', 1],
    ]);
    expect(await recipients()).toEqual([]);
});

test('a report is sent once per period and recipient, across ticks and a restart in the middle of a send', async () => {
    const { owner, sql, enable, ledger, subscribe, get } = await mailbox('once');
    await enable();
    await subscribe('vic', 'viewer');
    await owner.deliveries('hung');
    await owner.startMail(mondayMorning);
    await owner.recreate().catch(() => {});

    const restarted = await get();
    await restarted.mailAt(mondayMorning + 5 * 60_000);
    const resumed = (await restarted.takeMail()).map(({ to }) => to);
    await restarted.mailAt(mondayMorning + 60 * 60_000);

    expect(resumed.length).toBe(1);
    expect(await restarted.takeMail()).toEqual([]);
    expect((await ledger()).map(({ status, attempts }) => [status, attempts]).sort()).toEqual([
        ['sending', 1],
        ['sent', 1],
    ]);
    await sql.exec("UPDATE email_sends SET claimed_at = ? WHERE status = 'sending'", Date.now() - 10 * 60_000);
    expect(await restarted.emailFailures()).toMatchObject([{ state: 'unknown', type: 'weekly', attempts: 1 }]);
});

test('a refused send is retried twice, then shown as failed; a send with no answer is never repeated', async () => {
    const { owner, enable, ledger } = await mailbox('retries');
    await enable();
    await owner.deliveries('unonboarded', 'unonboarded', 'unonboarded', 'unonboarded');
    const minute = 60_000;
    for (const minutes of [0, 5, 20, 40, 60, 80]) await owner.mailAt(mondayMorning + minutes * minute);

    expect(await ledger()).toEqual([{ type: 'weekly', period: '2027-03-01', user_id: 'ada', status: 'failed', attempts: 3 }]);
    expect(await owner.takeMail()).toEqual([]);
    expect(await owner.emailFailures()).toMatchObject([
        { state: 'failed', name: 'ada', attempts: 3, error: "This domain isn't set up for sending in this Cloudflare account." },
    ]);

    await owner.limitCalls(20);
    await owner.deliveries('hung');
    for (const minutes of [0, 30]) await owner.mailAt(mondayMorning + 7 * day + minutes * minute);

    expect((await owner.takeMail()).length).toBe(1);
    expect((await ledger()).at(-1)).toMatchObject({ period: '2027-03-08', status: 'sending', attempts: 1 });
});

test('the daily report skips a day without activity, and an upgrade notice reaches each admin once', async () => {
    const { owner, enable, subscribe, recipients, ledger } = await mailbox('daily');
    await enable();
    await owner.saveReportSubscriptions('ada', { weekly: false, daily: true, upgrade: true });
    await subscribe('vic', 'viewer', { weekly: false, daily: false, upgrade: true });
    const tuesday = mondayMorning + day;

    await owner.mailAt(tuesday);
    expect(await recipients()).toEqual([]);
    const skipped = { type: 'daily', period: '2027-03-02', user_id: 'ada', status: 'skipped', attempts: 0 };
    expect(await ledger()).toEqual([skipped]);

    await owner.recordRun('late-run', repository, { ...workflowRun, id: 9 } as never);
    await owner.recordJob('late-job', repository, {
        ...workflowJob,
        id: 9,
        run_id: 9,
        labels: [runnerLabel(9, 'standard-2')],
        status: 'completed',
        conclusion: 'success',
        created_at: new Date(monday + 3_600_000).toISOString(),
        started_at: new Date(monday + 3_600_000).toISOString(),
        completed_at: new Date(monday + 3_700_000).toISOString(),
        runner_id: 9,
    } as never);
    await owner.mailAt(tuesday + 5 * 60_000);
    expect(await recipients()).toEqual([]);
    expect(await ledger()).toEqual([skipped]);

    await owner.upgradeFor({ version: '0.0.1', url: 'https://example.com/older' });
    await owner.mailAt(tuesday + 60_000);
    expect(await recipients()).toEqual([]);

    await owner.upgradeFor({ version: '2.0.0', url: 'https://github.com/DefectiveCode/cloudflare-actions-runner/releases' });
    await owner.mailAt(tuesday + 5 * 60_000);
    await owner.mailAt(tuesday + day);

    const sent = await owner.takeMail();
    expect(sent.map(({ to, subject }) => [to, subject])).toEqual([['ada@example.com', 'Defective Runners 2.0.0 is available']]);
});

test('a report that cannot be prepared is not claimed, shows as a preparation error and is sent once it can be', async () => {
    const { owner, sql, enable, ledger, subscribe, recipients } = await mailbox('unprepared');
    await enable();
    await subscribe('vic', 'viewer');
    await owner.saveReportSubscriptions('ada', { weekly: true, daily: true, upgrade: true });
    await sql.exec('ALTER TABLE launches RENAME TO hidden_launches');
    await owner.mailAt(mondayMorning);

    const failures = await owner.emailFailures();
    expect(failures.map(({ type, name, state, attempts }) => [type, name, state, attempts]).sort()).toEqual([
        ['daily', 'ada', 'unprepared', 0],
        ['weekly', 'ada', 'unprepared', 0],
        ['weekly', 'vic', 'unprepared', 0],
    ]);
    expect(failures.filter(({ error }) => !error!.includes('no such table'))).toEqual([]);
    expect(await recipients()).toEqual([]);

    await sql.exec('ALTER TABLE hidden_launches RENAME TO launches');
    await owner.mailAt(mondayMorning + 20 * 60_000);

    expect(await recipients()).toEqual(['ada@example.com', 'vic@example.com']);
    expect((await ledger()).map(({ type, status, attempts }) => [type, status, attempts])).toEqual([
        ['daily', 'skipped', 0],
        ['weekly', 'sent', 1],
        ['weekly', 'sent', 1],
    ]);
    expect(await owner.emailFailures()).toEqual([]);
});

test('a day whose only activity is a recovery by a job queued the day before is still reported', async () => {
    const { owner, enable, recipients } = await mailbox('recovery-only');
    await enable();
    await owner.saveReportSubscriptions('ada', { weekly: false, daily: true, upgrade: true });
    const job = seeder(owner, monday);
    await job('aaa', 'ci', 'e2e', 'failure', -2000, 10);
    await job('aaa', 'ci', 'e2e', 'success', -5, 10);

    await owner.mailAt(mondayMorning + day);

    expect(await recipients()).toEqual(['ada@example.com']);
});

test('the alarm tick delivers due reports after the runner pass', async () => {
    const { owner, enable } = await mailbox('tick');
    await enable();
    await owner.saveReportSubscriptions('ada', { weekly: false, daily: false, upgrade: true });
    await owner.upgradeFor({ version: '3.0.0', url: 'https://example.com/release' });
    await owner.makeTickDue();
    await owner.tick();
    await owner.mailSettled();

    expect((await owner.takeMail()).map(({ subject }) => subject)).toEqual(['Defective Runners 3.0.0 is available']);
    expect(await owner.armed()).not.toBeNull();
});
