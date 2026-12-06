import { customMinimums, parseLabel, runnerLabel, type CustomSize, type InstanceType } from './cloudflare';

const runId = '${{ github.run_id }}';

export type CustomInput = Record<keyof CustomSize, string>;

export const customFields = [
    { key: 'cpu', label: 'CPU', unit: 'vCPU' },
    { key: 'ram', label: 'RAM', unit: 'GiB' },
    { key: 'disk', label: 'Disk', unit: 'GB' },
] as const;

export function builtLabel(size: InstanceType | CustomInput) {
    const label = runnerLabel(runId, size);
    return parseLabel(label.replace(runId, '1')) ? label : undefined;
}

export const minimumText = (key: keyof CustomSize, unit: string) => `At least ${customMinimums[key]} ${unit}.`;

export function fieldError(key: keyof CustomSize, value: string, unit: string) {
    if (!/^\d+(\.\d+)?$/.test(value)) return 'Enter a number.';
    if (Number(value) < customMinimums[key]) return minimumText(key, unit);
}

export const exampleWorkflow = (label: string) => `name: Runner test
on: [push, workflow_dispatch]

jobs:
  test:
    runs-on: ${label}
    steps:
      - uses: actions/checkout@v7
      - run: echo "Running on Cloudflare"`;
