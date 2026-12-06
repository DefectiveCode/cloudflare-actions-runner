import { expect, test } from 'bun:test';
import type { Snapshot } from '../app/lib/activity';
import { health, installation, spending, versions } from '../app/lib/playground/activity';
import { problemRecords } from '../app/lib/playground/jobs';
import { snapshot } from '../app/lib/playground/run';
import { releaseLimits } from '../app/lib/limits';
import { capacity, deliveryLevel, outdatedItems, recentProblems, spendingState } from '../app/lib/system-health';
import { job } from '../app/lib/playground/jobs';
import { iso } from '../app/lib/playground/names';

const base = (changes: Partial<Snapshot> = {}) => snapshot({ health: health.verified, ...changes });

test('out of date means a product update, or a runner version that is behind, downloading, unsupported or failed to download', () => {
    expect(outdatedItems(base())).toEqual([]);
    const update = { current: '1.0.0', latest: '1.1.0', url: 'https://example.com', repository: null };
    const kinds = (own: Snapshot['installation']) => outdatedItems(base({ installation: own })).map(({ kind, level }) => [kind, level]);
    expect(kinds(installation({ update }))).toEqual([['product', 'warning']]);
    expect(kinds(versions[2][1])).toEqual([['runner', 'warning']]);
    expect(kinds(versions[3][1])).toEqual([['runner', 'warning']]);
    expect(kinds(versions[4][1])).toEqual([['runner', 'error']]);
    expect(kinds(versions[5][1])).toEqual([['runner', 'error']]);
    expect(kinds(installation({ update, runnerSupport: versions[5][1].runnerSupport }))).toEqual([
        ['product', 'warning'],
        ['runner', 'error'],
    ]);
});

test('webhook delivery warns while failed deliveries wait for redelivery', () => {
    expect(deliveryLevel(base())).toBe('ok');
    expect(deliveryLevel(base({ health: { ...health.verified, failedDeliveries: 2 } }))).toBe('warning');
});

test('runner problems are counted by type over the last 24 hours only', () => {
    expect(recentProblems(base({ launches: [] })).total).toBe(0);
    const { launches } = problemRecords();
    const counted = recentProblems(base({ launches }));
    expect(counted.total).toBe(5);
    expect(counted.reasons.map(([reason]) => reason)).toEqual(['failed_to_start', 'unclaimed_timeout', 'lifetime_limit', 'lost', 'mismatched']);
    const old = launches.map((launch) => ({ ...launch, launchedAt: iso(2 * 86_400) }));
    expect(recentProblems(base({ launches: old })).total).toBe(0);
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
    expect(full).toMatchObject({ running: 2, limit: 2, waiting: 2, level: 'warning', oldest: iso(900) });
    expect(capacity(base({ limits, liveRunners: running(2), jobs: [] }))).toMatchObject({ waiting: 0, oldest: null, level: 'ok' });
});
