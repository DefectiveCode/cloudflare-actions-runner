import { groupBy, sortBy } from 'es-toolkit';
import type { Job } from './proof';

type Execution = { key: string; attempt: number; id: number; conclusion: string | null };

export const jobStatuses = ['waiting', 'queued', 'in_progress', 'completed'] as const;

export const rerunConclusions = ['failure', 'timed_out', 'startup_failure', 'cancelled'];

export function supersededJobs<T extends object>(jobs: readonly T[], identify: (job: T) => Execution): Set<T> {
    const superseded = new Set<T>();
    const rerunLikelihood = (job: T) => Number(rerunConclusions.includes(identify(job).conclusion ?? ''));
    for (const sharing of Object.values(groupBy(jobs, (job) => identify(job).key))) {
        const oldestFirst = sortBy(sharing, [(job) => identify(job).id]);
        let current: T[] = [];
        for (const attempt of Object.values(groupBy(oldestFirst, (job) => identify(job).attempt))) {
            const keptFirst = sortBy(current, [rerunLikelihood, (job) => identify(job).id]);
            for (const replaced of keptFirst.splice(Math.max(0, keptFirst.length - attempt.length))) superseded.add(replaced);
            current = [...keptFirst, ...attempt];
        }
    }
    return superseded;
}

export const elapsedMs = (start: string, end: string) => Date.parse(end) - Date.parse(start);
export const secondsBetween = (start: string, end: string) => Math.round(elapsedMs(start, end) / 1000);
export const started = (job: Job): job is Job & { startedAt: string; runnerId: number } => Boolean(job.runnerId) && job.startedAt !== null;
export const runtime = (job: Job, snapshotAt: string) => (started(job) ? secondsBetween(job.startedAt, job.completedAt ?? snapshotAt) : null);
export const wait = (job: Job, snapshotAt: string) => secondsBetween(job.createdAt, (started(job) ? job.startedAt : job.completedAt) ?? snapshotAt);
const grouped = new Intl.NumberFormat('en-US');
export const formatCount = (value: number) => grouped.format(value);
export const duration = (seconds: number) => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
    return `${formatCount(Math.floor(seconds / 86_400))}d ${Math.floor((seconds % 86_400) / 3600)}h`;
};
const sizeUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
export const fileSize = (bytes: number) => {
    const power = Math.min(sizeUnits.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3));
    return new Intl.NumberFormat('en', { style: 'unit', unit: sizeUnits[power], maximumFractionDigits: 1 }).format(bytes / 1000 ** power);
};
export const quantity = (count: number, noun: string, plural = `${noun}s`) => `${formatCount(count)} ${count === 1 ? noun : plural}`;
export const ago = (value: string, now: string) => `${Math.floor(secondsBetween(value, now) / 60)} min ago`;

export const runUrl = ({ repository, runId, attempt }: Pick<Job, 'repository' | 'runId' | 'attempt'>) =>
    `https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`;
export const repositoryUrl = (repository: string) => `https://github.com/${repository}`;
export const branchUrl = (repository: string, branch: string) =>
    `${repositoryUrl(repository)}/tree/${branch.split('/').map(encodeURIComponent).join('/')}`;
export const commitUrl = (repository: string, sha: string) => `${repositoryUrl(repository)}/commit/${sha}`;
export const pullRequestUrl = (repository: string, number: number) => `https://github.com/${repository}/pull/${number}`;

export const shortRefs = (value: string) => value.replace(/(@[0-9a-f]{7})[0-9a-f]{33}\b/g, '$1');

const outcomes: Record<string, string> = { success: 'Succeeded', cancelled: 'Canceled', failure: 'Failed', in_progress: 'Running', queued: 'Queued' };
export const outcome = ({ conclusion, status }: { conclusion: string | null; status: string }) =>
    outcomes[conclusion ?? status] ?? (conclusion ?? status).replaceAll('_', ' ');
