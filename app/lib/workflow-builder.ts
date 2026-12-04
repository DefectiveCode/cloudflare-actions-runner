import { customMinimums, parseLabel, runnerLabel, type CustomSize, type InstanceType } from './cloudflare';

const runId = '${{ github.run_id }}';

export type CustomInput = Record<keyof CustomSize, string>;

export const customFields = [
    { key: 'cpu', label: 'CPU', unit: 'vCPU', step: 0.5 },
    { key: 'ram', label: 'RAM', unit: 'GiB', step: 1 },
    { key: 'disk', label: 'Disk', unit: 'GB', step: 1 },
] as const;

export function builtLabel(size: InstanceType | CustomInput) {
    const label = runnerLabel(runId, size);
    return parseLabel(label.replace(runId, '1')) ? label : undefined;
}

export function fieldError(key: keyof CustomSize, value: string, unit: string) {
    if (!/^\d+(\.\d+)?$/.test(value)) return 'Enter a number.';
    if (Number(value) < customMinimums[key]) return `At least ${customMinimums[key]} ${unit}.`;
}

export function stepped(key: keyof CustomSize, value: string, step: number, direction: 1 | -1) {
    const current = Number(value) || 0;
    const next = direction > 0 ? Math.floor(current / step) + 1 : Math.ceil(current / step) - 1;
    return `${Math.max(customMinimums[key], next * step)}`;
}

export const exampleWorkflow = (label: string) => `name: Runner test
on: [push, workflow_dispatch]

jobs:
  test:
    runs-on: ${label}
    steps:
      - uses: actions/checkout@v7
      - run: echo "Running on Cloudflare"`;
