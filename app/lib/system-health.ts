import { countBy } from 'es-toolkit';
import {
    isProblem,
    problemReasons,
    queuedRows,
    spendingWarning,
    type ProblemLaunch,
    type ProblemReason,
    type Snapshot,
    type Spending,
} from './activity';
import type { SendFailure } from './email';
import { failingChecks, type AppAccess } from './github-app';
import { versionState } from './runner-version-state';
import type { EmailSettings } from './email';

export type Level = 'ok' | 'warning' | 'error';

export type SystemHealthData = Readonly<{ failedDeliveries: number; lastEmailSentAt: string | null }>;

export type Check<T> = Readonly<{ isSuccess: boolean; isError: boolean; data: T | undefined }>;

export type Checks = Readonly<{
    access: Check<AppAccess | null>;
    failures: Check<readonly SendFailure[]>;
    email: Check<EmailSettings>;
    system: Check<SystemHealthData>;
}>;

export type RowId = 'installation' | 'webhook' | 'email' | 'problems' | 'spending' | 'capacity' | 'runner' | 'permissions';

export type Row = Readonly<{ level: Level; label?: string }>;

const day = 86_400_000;

export function outdatedItems({ installation }: Pick<Snapshot, 'installation'>): ('product' | 'runner')[] {
    const { update, runnerSupport: support, runnerDownload: reported } = installation;
    const state = support && versionState(support, reported);
    return [...(update ? (['product'] as const) : []), ...(state && state !== 'current' ? (['runner'] as const) : [])];
}

export function recentProblems({ launches, snapshotAt }: Pick<Snapshot, 'launches' | 'snapshotAt'>) {
    const since = Date.parse(snapshotAt) - day;
    const problems = launches.filter((launch): launch is ProblemLaunch => isProblem(launch) && Date.parse(launch.stoppedAt) >= since);
    const counts = countBy(problems, ({ stopReason }) => stopReason);
    return {
        total: problems.length,
        reasons: (Object.keys(problemReasons) as ProblemReason[])
            .filter((reason) => counts[reason])
            .map((reason) => [reason, counts[reason]] as const),
    };
}

export function spendingState(spending: Spending | null): { level: Level; held: boolean } {
    if (!spending) return { level: 'ok', held: false };
    if (spending.spent >= spending.cap) return { level: 'error', held: true };
    return { level: spending.spent >= spending.cap * spendingWarning ? 'warning' : 'ok', held: false };
}

export function capacity(snapshot: Snapshot) {
    const running = snapshot.liveRunners.length;
    const waiting = queuedRows(snapshot).filter(({ state }) => state === 'waiting');
    const oldest = waiting.length
        ? waiting.reduce((first, { job }) => (job.createdAt < first ? job.createdAt : first), waiting[0].job.createdAt)
        : null;
    return {
        running,
        waiting: waiting.length,
        oldest,
        level: (running >= snapshot.limits.concurrent && waiting.length > 0 ? 'warning' : 'ok') as Level,
    };
}

const unknown = ({ isError }: { isError: boolean }): Row => (isError ? { level: 'warning', label: 'Unknown' } : { level: 'ok', label: 'Checking' });

export function assess(snapshot: Snapshot, { access, failures, email, system }: Checks) {
    const outdated = outdatedItems(snapshot);
    const { health, installation, spending } = snapshot;
    const permissionsBroken = access.data ? failingChecks(access.data).length > 0 : false;
    const failedDeliveries = system.data?.failedDeliveries ?? 0;
    const failedEmails = failures.data?.length ?? 0;
    const emailKnown = email.isSuccess && failures.isSuccess;
    const rows: Record<RowId, Row> = {
        installation: { level: health.status === 'verified' ? 'ok' : health.status === 'connected' ? 'warning' : 'error' },
        webhook: system.isSuccess ? { level: failedDeliveries > 0 ? 'warning' : 'ok' } : unknown(system),
        email: !emailKnown
            ? unknown({ isError: email.isError || failures.isError })
            : failedEmails > 0
              ? { level: 'warning' }
              : email.data!.enabled
                ? { level: 'ok', label: 'Configured' }
                : { level: 'ok', label: 'Not configured' },
        problems: { level: recentProblems(snapshot).total > 0 ? 'warning' : 'ok' },
        spending: { level: spendingState(spending).level, label: spending ? undefined : 'No cap' },
        capacity: { level: capacity(snapshot).level },
        runner: outdated.includes('runner')
            ? { level: 'warning' }
            : installation.runnerSupport
              ? { level: 'ok', label: 'Up to date' }
              : { level: 'warning', label: 'Not checked' },
        permissions: access.isSuccess ? { level: permissionsBroken ? 'error' : 'ok' } : unknown(access),
    };
    const known = [access, failures, email, system].every(({ isSuccess }) => isSuccess);
    return {
        outdated,
        permissionsBroken,
        deliveryBroken: failedDeliveries > 0,
        failedDeliveries,
        failedEmails,
        rows,
        clear: known && outdated.length === 0 && Object.values(rows).every(({ level }) => level === 'ok'),
    };
}

export const lastSend = (system: Check<SystemHealthData>): 'checking' | 'unavailable' | { at: string | null } =>
    system.isSuccess ? { at: system.data!.lastEmailSentAt } : system.isError ? 'unavailable' : 'checking';
