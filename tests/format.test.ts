import { expect, test } from 'bun:test';
import { duration, formatCount, money, quantity, relativeTime } from '../app/lib/format';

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

test('relative times name the largest whole unit, then give way to a date in the viewer’s zone', () => {
    const now = '2026-12-05T12:00:00Z';
    const ago = (seconds: number) => relativeTime(new Date(Date.parse(now) - seconds * 1000).toISOString(), now, 'UTC');
    expect([0, 59, -30].map(ago)).toEqual(['just now', 'just now', 'just now']);
    expect([60, 7 * 60, 59 * 60 + 59, 3600, 7 * 3600, 86_399, 86_400, 3 * 86_400, 29 * 86_400].map(ago)).toEqual([
        '1 minute ago',
        '7 minutes ago',
        '59 minutes ago',
        '1 hour ago',
        '7 hours ago',
        '23 hours ago',
        '1 day ago',
        '3 days ago',
        '29 days ago',
    ]);
    expect([30 * 86_400, 90 * 86_400].map(ago)).toEqual(['05 Nov 2026', '06 Sep 2026']);
    expect(relativeTime('2026-11-05T02:00:00Z', now, 'Asia/Tokyo')).toBe('05 Nov 2026');
});
