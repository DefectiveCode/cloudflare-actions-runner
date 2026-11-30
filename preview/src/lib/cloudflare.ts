export const workerName = 'cloudflare-actions-runner';

export function workerLogsUrl(worker: string): string {
    return `https://dash.cloudflare.com/?to=/:account/workers/services/view/${worker}/production/observability/logs`;
}
