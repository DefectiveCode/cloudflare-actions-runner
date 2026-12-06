import { expect, test } from 'bun:test';
import type { Snapshot } from '../app/lib/activity';
import { health, installation, spending, versions } from '../app/lib/playground/activity';
import { problemRecords } from '../app/lib/playground/jobs';
import { snapshot } from '../app/lib/playground/run';
import { releaseLimits } from '../app/lib/limits';
import { assess, capacity, lastSend, outdatedItems, recentProblems, spendingState } from '../app/lib/system-health';
import { job } from '../app/lib/playground/jobs';
import { iso } from '../app/lib/playground/names';

const base = (changes: Partial<Snapshot> = {}) => snapshot({ health: health.verified, ...changes });

test('out of date means a product update, or a runner version that is behind, downloading, unsupported or failed to download', () => {
    expect(outdatedItems(base())).toEqual([]);
    const update = { current: '1.0.0', latest: '1.1.0', url: 'https://example.com', repository: null };
    const kinds = (own: Snapshot['installation']) => outdatedItems(base({ installation: own }));
    expect(kinds(installation({ update }))).toEqual(['product']);
    for (const index of [2, 3, 4, 5]) expect(kinds(versions[index][1])).toEqual(['runner']);
    expect(kinds(installation({ update, runnerSupport: versions[5][1].runnerSupport }))).toEqual(['product', 'runner']);
});

test('runner problems are counted by type, by when the runner stopped, over the last 24 hours', () => {
    expect(recentProblems(base({ launches: [] })).total).toBe(0);
    const { launches } = problemRecords();
    const counted = recentProblems(base({ launches }));
    expect(counted.total).toBe(5);
    expect(counted.reasons.map(([reason]) => reason)).toEqual(['failed_to_start', 'unclaimed_timeout', 'lifetime_limit', 'lost', 'mismatched']);
    const launchedLongAgoStoppedNow = launches.map((launch) => ({ ...launch, launchedAt: iso(3 * 86_400), stoppedAt: iso(60) }));
    expect(recentProblems(base({ launches: launchedLongAgoStoppedNow })).total).toBe(5);
    const launchedNowStoppedLongAgo = launches.map((launch) => ({ ...launch, launchedAt: iso(60), stoppedAt: iso(2 * 86_400) }));
    expect(recentProblems(base({ launches: launchedNowStoppedLongAgo })).total).toBe(0);
});

test('the spending cap is ok below 80 percent, warns from there, and holds new runners once reached', () => {
    expect(spendingState(null)).toEqual({ level: 'ok', held: false });
    expect(spendingState(spending(10))).toEqual({ level: 'ok', held: false });
    expect(spendingState(spending(20))).toEqual({ level: 'warning', held: false });
    expect(spendingState(spending(25))).toEqual({ level: 'error', held: true });
});

test('capacity warns only when every slot is taken and a job is waiting, and names the oldest waiting job', () => {
    const queued = (age: number) =>
        job({ status: 'queued', conclusion: null, startedAt: null, completedAt: null, runnerId: null, runnerName: null, createdAt: iso(age) });
    const running = (count: number) =>
        Array.from({ length: count }, (_, index) => ({ launchId: `r${index}`, label: 'cloudflare=1/runner=basic', state: 'running' as const }));
    const limits = { ...releaseLimits, concurrent: 2 };
    expect(capacity(base({ limits, liveRunners: running(1), jobs: [queued(900)] }))).toMatchObject({ running: 1, waiting: 1, level: 'ok' });
    const full = capacity(base({ limits, liveRunners: running(2), jobs: [queued(300), queued(900)] }));
    expect(full).toMatchObject({ running: 2, waiting: 2, level: 'warning', oldest: iso(900) });
    expect(capacity(base({ limits, liveRunners: running(2), jobs: [] }))).toMatchObject({ waiting: 0, oldest: null, level: 'ok' });
});

const done = { isSuccess: true, isError: false };
const checks = {
    access: { ...done, data: null },
    failures: { ...done, data: [] },
    email: { ...done, data: { enabled: true } as never },
    system: { ...done, data: { failedDeliveries: 0, lastEmailSentAt: null } },
};

test('the assessment is clear only when every check succeeded and every row is ok, and delivery failures are counted from the admin projection', () => {
    expect(assess(base({ launches: [] }), checks).clear).toBe(true);
    expect(assess(base({ launches: [] }), { ...checks, system: { isSuccess: false, isError: false, data: undefined } }).clear).toBe(false);
    const failing = assess(base({ launches: [] }), { ...checks, system: { ...done, data: { failedDeliveries: 2, lastEmailSentAt: null } } });
    expect([failing.clear, failing.deliveryBroken, failing.rows.webhook.level]).toEqual([false, true, 'warning']);
    expect(assess(base({ launches: [], installation: installation({ runnerSupport: null }) }), checks).rows.runner).toEqual({
        level: 'warning',
        label: 'Not checked',
    });
});

test('the last send is checking while pending, unavailable if the check failed, and empty only when it succeeded without one', () => {
    expect(lastSend({ isSuccess: false, isError: false, data: undefined })).toBe('checking');
    expect(lastSend({ isSuccess: false, isError: true, data: undefined })).toBe('unavailable');
    expect(lastSend({ isSuccess: true, isError: false, data: { failedDeliveries: 0, lastEmailSentAt: null } })).toEqual({ at: null });
    expect(lastSend({ isSuccess: true, isError: false, data: { failedDeliveries: 0, lastEmailSentAt: '2026-12-01T00:00:00Z' } })).toEqual({
        at: '2026-12-01T00:00:00Z',
    });
});
