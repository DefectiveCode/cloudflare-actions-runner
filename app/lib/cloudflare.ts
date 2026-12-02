export const workerName = 'cloudflare-actions-runner';
export const instanceTypes = {
    lite: { vcpu: 1 / 16, memoryGib: 0.25, diskGb: 2 },
    basic: { vcpu: 1 / 4, memoryGib: 1, diskGb: 4 },
    'standard-1': { vcpu: 1 / 2, memoryGib: 4, diskGb: 8 },
    'standard-2': { vcpu: 1, memoryGib: 6, diskGb: 12 },
    'standard-3': { vcpu: 2, memoryGib: 8, diskGb: 16 },
    'standard-4': { vcpu: 4, memoryGib: 12, diskGb: 20 },
} as const;
export type InstanceType = keyof typeof instanceTypes;
export const instanceNames = Object.keys(instanceTypes) as InstanceType[];
export const instanceSpec = (instance: InstanceType) => {
    const { vcpu, memoryGib, diskGb } = instanceTypes[instance];
    return `${vcpu} vCPU, ${memoryGib} GiB memory and ${diskGb} GB disk`;
};
export const runnerVersion = '2.338.2';
export const retryableReasons = ['failed_to_start', 'unclaimed_timeout'] as const;
export const claimedProblemReasons = ['lifetime_limit', 'lost'] as const;
export const stopReasons = [...retryableReasons, ...claimedProblemReasons, 'completed'] as const;
export type StopReason = (typeof stopReasons)[number];
export const runnerLabel = (runId: number | string, instance: InstanceType) => `cloudflare=${runId}/runner=${instance}`;
export const labelInstance = (label: string) => label.slice(label.lastIndexOf('=') + 1) as InstanceType;

const accountDashboard = 'https://dash.cloudflare.com/?to=/:account';

export const workersDashboardUrl = `${accountDashboard}/workers-and-pages`;

export const containersDashboardUrl = `${accountDashboard}/workers/containers`;

export const durableObjectsDashboardUrl = `${accountDashboard}/workers/durable-objects`;

const workerUrl = (worker: string) => `${accountDashboard}/workers/services/view/${worker}/production`;

export const workerSettingsUrl = (worker: string) => `${workerUrl(worker)}/settings`;

export function workerLogsUrl(worker: string): string {
    return `${workerUrl(worker)}/observability/logs`;
}
