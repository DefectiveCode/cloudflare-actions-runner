import { expect, test } from 'bun:test';
import { instanceNames, parseLabel } from '../app/lib/cloudflare';
import { builtLabel, exampleWorkflow, fieldError, stepped } from '../app/lib/workflow-builder';

const accepted = (label: string) => parseLabel(label.replace('${{ github.run_id }}', '42'));

test('every label the builder writes is one the parser accepts', () => {
    for (const name of instanceNames) expect(accepted(builtLabel(name)!)?.profile).toBe(name);
    for (const custom of [
        { cpu: '2', ram: '8', disk: '16' },
        { cpu: '0.0625', ram: '0.25', disk: '2' },
    ]) {
        expect(accepted(builtLabel(custom)!)?.profile).toBe(`cpu=${custom.cpu}/ram=${custom.ram}/disk=${custom.disk}`);
    }
    expect(exampleWorkflow(builtLabel('lite')!)).toContain('    runs-on: cloudflare=${{ github.run_id }}/runner=lite\n');
});

test('it writes nothing the parser would reject', () => {
    for (const cpu of ['', '0.01', '-1', '1e3', '.5', '2/runner=lite']) expect(builtLabel({ cpu, ram: '8', disk: '16' })).toBeUndefined();
    expect(fieldError('ram', '0.1', 'GiB')).toBe('At least 0.25 GiB.');
    expect(fieldError('ram', '', 'GiB')).toBe('Enter a number.');
});

test('steppers move between multiples and stop at the minimum', () => {
    expect(stepped('cpu', '0.5', 0.5, -1)).toBe('0.0625');
    expect(stepped('cpu', '0.0625', 0.5, 1)).toBe('0.5');
    expect(stepped('disk', '2', 1, -1)).toBe('2');
    expect(stepped('ram', '8', 1, 1)).toBe('9');
});
