import { isProblem, problemReasons, queuedRows, spendingWarning, type ProblemReason, type Snapshot, type Spending } from './activity';
import type { ProductUpdate } from './product';
import { versionState } from './runner-version-state';

export type Level = 'ok' | 'warning' | 'error';

export type Outdated = { kind: 'product'; level: 'warning'; update: ProductUpdate } | { kind: 'runner'; level: 'warning' | 'error' };

const day = 86_400_000;

export function outdatedItems({ installation }: Pick<Snapshot, 'installation'>): Outdated[] {
    const { update, runnerSupport: support, runnerDownload: reported } = installation;
    const state = support && versionState(support, reported);
    return [
        ...(update ? [{ kind: 'product', level: 'warning', update } as const] : []),
        ...(state && state !== 'current'
            ? [{ kind: 'runner', level: state === 'unsupported' || state === 'download_failed' ? 'error' : 'warning' } as const]
            : []),
    ];
}

export const deliveryLevel = ({ health }: Pick<Snapshot, 'health'>): Level => (health.failedDeliveries > 0 ? 'warning' : 'ok');

export function recentProblems({ launches, snapshotAt }: Pick<Snapshot, 'launches' | 'snapshotAt'>) {
    const since = Date.parse(snapshotAt) - day;
    const counts: Partial<Record<ProblemReason, number>> = {};
    for (const launch of launches) {
        if (isProblem(launch) && Date.parse(launch.launchedAt) >= since) counts[launch.stopReason] = (counts[launch.stopReason] ?? 0) + 1;
    }
    const reasons = (Object.keys(problemReasons) as ProblemReason[]).filter((reason) => counts[reason]);
    return { total: reasons.reduce((sum, reason) => sum + counts[reason]!, 0), reasons: reasons.map((reason) => [reason, counts[reason]!] as const) };
}

export function spendingState(spending: Spending | null): { level: Level; held: boolean } {
    if (!spending) return { level: 'ok', held: false };
    if (spending.spent >= spending.cap) return { level: 'error', held: true };
    return { level: spending.spent >= spending.cap * spendingWarning ? 'warning' : 'ok', held: false };
}

export function capacity(snapshot: Snapshot) {
    const running = snapshot.liveRunners.length;
    const limit = snapshot.limits.concurrent;
    const waiting = queuedRows(snapshot).filter(({ state }) => state === 'waiting');
    const oldest = waiting.length
        ? waiting.reduce((first, { job }) => (job.createdAt < first ? job.createdAt : first), waiting[0].job.createdAt)
        : null;
    return { running, limit, waiting: waiting.length, oldest, level: (running >= limit && waiting.length > 0 ? 'warning' : 'ok') as Level };
}
