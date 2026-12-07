import { expect, test } from 'bun:test';
import { buckets, periodStart, type Records } from '../app/lib/activity';
import { isTimeZone } from '../app/lib/dates';
import { dateFormats } from '../app/lib/format';

const job = (id: number, createdAt: string) => ({ id, status: 'completed', conclusion: 'success', createdAt });

const records = { jobs: [job(1, '2026-12-01T18:29:00Z'), job(2, '2026-12-01T18:31:00Z')], launches: [] } as unknown as Records;

test('day buckets start at local midnight, so a job moves day with the time zone', () => {
    const chart = (zone: string) =>
        buckets(records, '2026-12-02T20:00:00Z', 7, zone)
            .slice(-3)
            .map(({ at, run }) => [at, run]);
    expect(chart('Asia/Kolkata')).toEqual([
        ['2026-11-30T18:30:00.000Z', 1],
        ['2026-12-01T18:30:00.000Z', 1],
        ['2026-12-02T18:30:00.000Z', 0],
    ]);
    expect(chart('UTC')).toEqual([
        ['2026-11-30T00:00:00.000Z', 0],
        ['2026-12-01T00:00:00.000Z', 2],
        ['2026-12-02T00:00:00.000Z', 0],
    ]);
});

test('a period crossing a daylight saving change keeps local midnights', () => {
    expect(periodStart('2026-11-03T04:30:00Z', 4, 'America/New_York')).toBe('2026-10-30T04:00:00.000Z');
    const starts = buckets(records, '2026-11-03T04:30:00Z', 4, 'America/New_York').map(({ at }) => at);
    expect(starts).toEqual(['2026-10-30T04:00:00.000Z', '2026-10-31T04:00:00.000Z', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z']);
});

test('today has one bucket per hour since local midnight', () => {
    const hours = buckets(records, '2026-12-01T20:00:00Z', 1, 'Asia/Kolkata');
    expect(hours.map(({ at, run }) => [dateFormats('Asia/Kolkata').clock(at), run])).toEqual([
        ['00:00', 1],
        ['01:00', 0],
    ]);
});

test('dates are written in the chosen zone, and unknown zones are rejected', () => {
    const at = '2026-12-01T20:46:15Z';
    expect(dateFormats('UTC').dateTime(at)).toBe('01 Dec 2026 20:46:15 UTC');
    const tokyo = dateFormats('Asia/Tokyo');
    expect([tokyo.shortDate(at), tokyo.clock(at), tokyo.time(at)]).toEqual(['02 Dec', '05:46', '05:46:15']);
    expect([isTimeZone('Asia/Calcutta'), isTimeZone('UTC'), isTimeZone('Mars/Olympus'), isTimeZone('')]).toEqual([true, true, false, false]);
});

test('days that follow a skipped midnight still start at local midnight', () => {
    expect(buckets(records, '2026-09-08T12:00:00Z', 3, 'America/Santiago').map(({ at }) => at)).toEqual([
        '2026-09-06T04:00:00.000Z',
        '2026-09-07T03:00:00.000Z',
        '2026-09-08T03:00:00.000Z',
    ]);
});
