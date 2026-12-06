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
export type Profile = InstanceType | `${string}=${string}`;
export const customMinimums = { cpu: 1 / 16, ram: 0.25, disk: 2 } as const;
export type CustomSize = Record<keyof typeof customMinimums, number>;
const customKeys = Object.keys(customMinimums) as (keyof CustomSize)[];
const decimal = /^\d+(\.\d+)?$/;
const isInstance = (value: string): value is InstanceType => Object.hasOwn(instanceTypes, value);

export function customSize(profile: string): CustomSize | undefined {
    const pairs = profile.split('/').map((segment) => segment.split('='));
    if (pairs.length !== customKeys.length || pairs.some((pair) => pair.length !== 2)) return;
    const given = new Map(pairs as [string, string][]);
    if (!customKeys.every((key) => decimal.test(given.get(key) ?? '') && Number(given.get(key)) >= customMinimums[key])) return;
    return Object.fromEntries(customKeys.map((key) => [key, Number(given.get(key))])) as CustomSize;
}

export function sizeOf(profile: Profile) {
    if (isInstance(profile)) return instanceTypes[profile];
    const { cpu, ram, disk } = customSize(profile)!;
    return { vcpu: cpu, memoryGib: ram, diskGb: disk };
}

export function containerInstance(profile: Profile) {
    if (isInstance(profile)) return profile;
    const { cpu, ram, disk } = customSize(profile)!;
    return { vcpu: cpu, memoryMib: Math.round(ram * 1024), diskMb: Math.round(disk * 1000) };
}

export const sizeText = (profile: Profile) => {
    const { vcpu, memoryGib, diskGb } = sizeOf(profile);
    return `${vcpu} vCPU · ${memoryGib} GiB · ${diskGb} GB`;
};

export const profileText = (profile: Profile) => (isInstance(profile) ? profile : sizeText(profile));

export const instanceSpec = (profile: Profile) => {
    const { vcpu, memoryGib, diskGb } = sizeOf(profile);
    return `${vcpu} vCPU, ${memoryGib} GiB memory and ${diskGb} GB disk`;
};
export const runnerVersion = '2.338.2';
export const retryableReasons = ['failed_to_start', 'unclaimed_timeout'] as const;
export const claimedProblemReasons = ['lifetime_limit', 'lost', 'mismatched'] as const;
export const stopReasons = [...retryableReasons, ...claimedProblemReasons, 'completed'] as const;
export type StopReason = (typeof stopReasons)[number];
export const runnerLabel = (runId: number | string, size: InstanceType | Record<keyof CustomSize, number | string>) =>
    `cloudflare=${runId}/${typeof size === 'string' ? `runner=${size}` : customKeys.map((key) => `${key}=${size[key]}`).join('/')}`;

export function parseLabel(label: string): { runId: string; profile: Profile } | undefined {
    const [, runId, segments] = label.match(/^cloudflare=(\d+)\/(.+)$/) ?? [];
    if (!segments) return;
    if (segments.startsWith('runner=')) {
        const name = segments.slice('runner='.length);
        return isInstance(name) ? { runId, profile: name } : undefined;
    }
    return customSize(segments) ? { runId, profile: segments as Profile } : undefined;
}

const accountDashboard = 'https://dash.cloudflare.com/?to=/:account';

export const workersDashboardUrl = `${accountDashboard}/workers-and-pages`;

export const emailSendingDashboardUrl = `${accountDashboard}/email-service/sending`;

export const containersDashboardUrl = `${accountDashboard}/workers/containers`;

export const durableObjectsDashboardUrl = `${accountDashboard}/workers/durable-objects`;

const workerUrl = (worker: string) => `${accountDashboard}/workers/services/view/${worker}/production`;

export const workerSettingsUrl = (worker: string) => `${workerUrl(worker)}/settings`;

export function workerLogsUrl(worker: string): string {
    return `${workerUrl(worker)}/observability/logs`;
}
