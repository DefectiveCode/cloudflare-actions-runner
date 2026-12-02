import type { Job } from './proof';

export const shortDate = (value: string) => new Date(value).toUTCString().slice(5, 11);
export const clock = (value: string) => value.slice(11, 16);
export const utc = (value: string) => `${new Date(value).toUTCString().slice(5, 25)} UTC`;
export const elapsedMs = (start: string, end: string) => Date.parse(end) - Date.parse(start);
export const secondsBetween = (start: string, end: string) => Math.round(elapsedMs(start, end) / 1000);
export const started = (job: Job): job is Job & { startedAt: string; runnerId: number } => Boolean(job.runnerId) && job.startedAt !== null;
export const runtime = (job: Job, snapshotAt: string) => (started(job) ? secondsBetween(job.startedAt, job.completedAt ?? snapshotAt) : null);
export const wait = (job: Job, snapshotAt: string) => secondsBetween(job.createdAt, (started(job) ? job.startedAt : job.completedAt) ?? snapshotAt);
export const duration = (seconds: number) => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`);
export const quantity = (count: number, noun: string, plural = `${noun}s`) => `${count} ${count === 1 ? noun : plural}`;
export const ago = (value: string, now: string) => `${Math.floor(secondsBetween(value, now) / 60)} min ago`;

export const runUrl = ({ repository, runId, attempt }: Pick<Job, 'repository' | 'runId' | 'attempt'>) =>
    `https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`;
export const pullRequestUrl = (repository: string, number: number) => `https://github.com/${repository}/pull/${number}`;

export const shortRefs = (value: string) => value.replace(/(@[0-9a-f]{7})[0-9a-f]{33}\b/g, '$1');

const outcomes: Record<string, string> = { success: 'Succeeded', cancelled: 'Canceled', failure: 'Failed', in_progress: 'Running', queued: 'Queued' };
export const outcome = ({ conclusion, status }: { conclusion: string | null; status: string }) =>
    outcomes[conclusion ?? status] ?? (conclusion ?? status).replaceAll('_', ' ');
