import { expect, test } from 'bun:test';
import { ratePerSecond } from '../app/lib/activity';
import { customMinimums, instanceNames, parseLabel, profileText, runnerLabel } from '../app/lib/cloudflare';

const parsed = (size: string) => parseLabel(`cloudflare=7/${size}`);

test('named and custom labels parse, in any order and with decimals', () => {
    expect(parsed('runner=standard-2')).toEqual({ runId: '7', profile: 'standard-2' });
    for (const size of ['cpu=2/ram=8/disk=16', 'disk=16/ram=0.5/cpu=0.5', 'cpu=0.0625/ram=0.25/disk=2', 'cpu=64/ram=512/disk=900']) {
        expect(parsed(size)).toEqual({ runId: '7', profile: size as never });
    }
    expect(profileText('ram=8/cpu=2/disk=16')).toBe('2 vCPU · 8 GiB · 16 GB');
    expect(profileText('lite')).toBe('lite');
});

test('anything else is not ours', () => {
    for (const size of [
        'cpu=2/ram=8',
        'cpu=0.01/ram=8/disk=16',
        'cpu=2/ram=0.2/disk=16',
        'cpu=2/ram=8/disk=1',
        'cpu=2/ram=8/disk=16/runner=standard-2',
        'runner=standard-2/cpu=2',
        'cpu=2/ram=8/gpu=1',
        'cpu=2/cpu=2/disk=16',
        'cpu=2/ram=8/disk=16/disk=16',
        'cpu=-2/ram=8/disk=16',
        'cpu=1e3/ram=8/disk=16',
        'cpu==2/ram=8/disk=16',
        'runner=toString',
    ]) {
        expect([size, parsed(size)]).toEqual([size, undefined]);
    }
    expect(parseLabel('ubuntu-latest')).toBeUndefined();
});

test('every label the builder can write parses back', () => {
    for (const name of instanceNames) expect(parseLabel(runnerLabel(7, name))?.profile).toBe(name);
    for (const size of [customMinimums, { cpu: 0.5, ram: 1.5, disk: 12 }]) {
        expect(parseLabel(runnerLabel(7, size))).toBeDefined();
    }
});

test('a custom size is priced from its own vCPU, memory and disk', () => {
    expect(ratePerSecond('cpu=1/ram=6/disk=12')).toBe(ratePerSecond('standard-2'));
    expect(ratePerSecond('cpu=2/ram=6/disk=12')).toBeGreaterThan(ratePerSecond('standard-2'));
});
