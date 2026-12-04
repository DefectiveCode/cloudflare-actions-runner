import gt from 'semver/functions/gt';

export type RunnerRelease = Readonly<{ version: string; publishedAt: string; sha256?: string | null }>;

export type RunnerDownload = Readonly<{ version: string; sha256: string; seconds: number; expired: boolean }>;

export type RunnerAttempt = Readonly<{ version: string; downloaded: boolean; launchedAt: number }>;

export type RunnerSupport = Readonly<{
    state: 'current' | 'behind' | 'downloading' | 'download_failed' | 'unsupported';
    latest: string;
    deadline: string | null;
    download?: string;
}>;

export const staleAfterDays = 7;
export const supportDays = 63;
export const downloadLeadDays = 14;
const downloadShareOfUnclaimed = 0.3;

export const runnerPolicyUrl =
    'https://docs.github.com/en/actions/reference/runners/self-hosted-runners#runner-software-updates-on-self-hosted-runners';

export const runnerReleaseUrl = (version: string) => `https://github.com/actions/runner/releases/tag/v${version}`;

const day = 86_400_000;

const newest = (releases: readonly RunnerRelease[]) => releases.reduce((best, release) => (gt(release.version, best.version) ? release : best));

const newerThan = (version: string, releases: readonly RunnerRelease[]) => releases.filter((release) => gt(release.version, version));

const supportEnds = (version: string, releases: readonly RunnerRelease[]) =>
    Math.min(...newerThan(version, releases).map(({ publishedAt }) => Date.parse(publishedAt))) + supportDays * day;

export function runnerSupport(installed: string, releases: readonly RunnerRelease[], now: string): RunnerSupport | null {
    if (!releases.length) return null;
    const newer = newerThan(installed, releases);
    if (!newer.length) return { state: 'current', latest: installed, deadline: null };
    const latest = newest(newer);
    const at = Date.parse(now);
    const deadline = supportEnds(installed, releases);
    const own = releases.find(({ version }) => version === installed);
    const behind = !own || Date.parse(latest.publishedAt) - Date.parse(own.publishedAt) > staleAfterDays * day;
    const usable = newer.filter(({ version, sha256 }) => sha256 && at <= supportEnds(version, releases));
    const download = at > deadline - downloadLeadDays * day && usable.length ? newest(usable).version : undefined;
    return {
        state: download ? 'downloading' : at > deadline ? 'unsupported' : behind ? 'behind' : 'current',
        latest: latest.version,
        deadline: new Date(deadline).toISOString(),
        ...(download && { download }),
    };
}

export function runnerDownload(
    installed: string,
    releases: readonly RunnerRelease[],
    now: string,
    unclaimedMinutes: number
): RunnerDownload | undefined {
    const support = runnerSupport(installed, releases, now);
    if (!support?.download) return;
    return {
        version: support.download,
        sha256: releases.find(({ version }) => version === support.download)!.sha256!,
        seconds: Math.round(unclaimedMinutes * 60 * downloadShareOfUnclaimed),
        expired: Date.parse(now) > Date.parse(support.deadline!),
    };
}

export function runnersInUse(installed: string, releases: readonly RunnerRelease[], now: string, attempt: RunnerAttempt | undefined) {
    const planned = runnerSupport(installed, releases, now);
    const actual = attempt && gt(attempt.version, installed) ? attempt : undefined;
    return {
        runnerVersion: actual?.downloaded ? actual.version : installed,
        runnerSupport:
            planned && actual && !actual.downloaded ? { ...planned, state: 'download_failed' as const, download: actual.version } : planned,
    };
}
