export const workerName = 'cloudflare-actions-runner';
export const runnerProfile = '2cpu-linux-x64';
export const stopReasons = ['failed_to_start', 'unclaimed_timeout', 'lifetime_limit', 'lost', 'completed'] as const;
export type StopReason = (typeof stopReasons)[number];
export const retryableReasons: readonly StopReason[] = ['failed_to_start', 'unclaimed_timeout'];
export const runnerLabel = (runId: number | string) => `cloudflare=${runId}/runner=${runnerProfile}`;

export function workerLogsUrl(worker: string): string {
    return `https://dash.cloudflare.com/?to=/:account/workers/services/view/${worker}/production/observability/logs`;
}
