import { expect, test } from 'bun:test';
import { money } from '../app/lib/activity';
import { duration, formatCount, quantity } from '../app/lib/jobs';

test('durations roll up into hours and days', () => {
    expect([59, 61, 3599, 3600, 7_380, 86_399, 86_400, 359_999, 9_999_999].map(duration)).toEqual([
        '59s',
        '1m 1s',
        '59m 59s',
        '1h 0m',
        '2h 3m',
        '23h 59m',
        '1d 0h',
        '4d 3h',
        '115d 17h',
    ]);
});

test('counts and money carry thousands separators', () => {
    expect([formatCount(1_284_332), quantity(12_000, 'job'), quantity(1, 'job')]).toEqual(['1,284,332', '12,000 jobs', '1 job']);
    expect([money(0), money(0.004), money(12_055.14), money(9_876_543.205)]).toEqual(['$0.00', '<$0.01', '$12,055.14', '$9,876,543.21']);
});
