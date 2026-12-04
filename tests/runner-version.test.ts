import { expect, test } from 'bun:test';
import { runnerDownload, runnerSupport } from '../app/lib/runner-version';

const day = 86_400_000;
const start = Date.parse('2026-09-01T00:00:00Z');
const at = (days: number) => new Date(start + days * day).toISOString();
const release = (version: string, days: number) => ({ version, publishedAt: at(days) });

test('no release list means no verdict, and the newest version is current with no deadline', () => {
    expect(runnerSupport('2.338.2', [], at(0))).toBeNull();
    expect(runnerSupport('2.338.2', [release('2.338.2', 0), release('2.338.0', -20)], at(400))).toEqual({
        state: 'current',
        latest: '2.338.2',
        deadline: null,
    });
});

test('a newer release within seven days of the installed one stays current, and an eighth day warns', () => {
    const verdict = (gap: number) => runnerSupport('2.338.2', [release('2.339.0', gap), release('2.338.2', 0)], at(gap));
    expect(verdict(7)).toMatchObject({ state: 'current', latest: '2.339.0' });
    expect(verdict(8)).toMatchObject({ state: 'behind', latest: '2.339.0' });
});

test('support ends 63 days after the first newer release, even when later ones are fresh', () => {
    const releases = [release('2.340.0', 70), release('2.339.0', 10), release('2.338.2', 0)];
    expect(runnerSupport('2.338.2', releases, at(73))).toEqual({ state: 'behind', latest: '2.340.0', deadline: at(73) });
    expect(runnerSupport('2.338.2', releases, at(74))).toMatchObject({ state: 'unsupported' });
});

test('versions compare numerically and a version missing from the list warns', () => {
    expect(runnerSupport('2.99.0', [release('2.100.0', 0)], at(1))).toMatchObject({ state: 'behind', latest: '2.100.0' });
});

test('new runners download the latest release only from fourteen days before the built-in one loses support', () => {
    const releases = [
        { ...release('2.340.0', 40), sha256: 'latest-digest', seconds: 90, expired: false },
        { ...release('2.339.0', 10), sha256: 'older-digest' },
        release('2.338.2', 0),
    ];
    expect(runnerDownload('2.338.2', releases, at(59), 5)).toBeUndefined();
    expect(runnerDownload('2.338.2', releases, at(60), 5)).toEqual({ version: '2.340.0', sha256: 'latest-digest', seconds: 90, expired: false });
    expect(runnerDownload('2.338.2', releases, at(200), 5)).toEqual({ version: '2.340.0', sha256: 'latest-digest', seconds: 90, expired: true });
    expect(runnerSupport('2.338.2', releases, at(60))).toMatchObject({ state: 'downloading', latest: '2.340.0', deadline: at(73) });
    expect(runnerDownload('2.340.0', releases, at(200), 5)).toBeUndefined();
});

test('a newest release without a digest is passed over for the newest one that has one and is still supported', () => {
    const releases = (gap: number) => [release('2.341.0', 40), { ...release('2.340.0', gap), sha256: 'usable' }, release('2.338.2', 0)];
    expect(runnerDownload('2.338.2', releases(30), at(80), 5)).toMatchObject({ version: '2.340.0', sha256: 'usable' });
    expect(runnerSupport('2.338.2', releases(30), at(80))).toMatchObject({ state: 'downloading', latest: '2.341.0', download: '2.340.0' });
    expect(runnerDownload('2.338.2', releases(30), at(110), 5)).toBeUndefined();
    expect(runnerSupport('2.338.2', releases(30), at(110))).toMatchObject({ state: 'unsupported' });
});
