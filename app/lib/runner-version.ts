export type RunnerRelease = Readonly<{ version: string; publishedAt: string; sha256?: string }>;

export type RunnerDownload = Readonly<{ version: string; sha256: string; seconds: number }>;

export type RunnerSupport = Readonly<{ state: 'current' | 'behind' | 'downloading' | 'unsupported'; latest: string; deadline: string | null }>;

export const staleAfterDays = 7;
export const supportDays = 63;
export const downloadLeadDays = 14;
const downloadShareOfUnclaimed = 0.3;

export const runnerPolicyUrl =
    'https://docs.github.com/en/actions/reference/runners/self-hosted-runners#runner-software-updates-on-self-hosted-runners';

export const runnerReleaseUrl = (version: string) => `https://github.com/actions/runner/releases/tag/v${version}`;

const day = 86_400_000;

export const compareVersions = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

export function runnerSupport(installed: string, releases: readonly RunnerRelease[], now: string): RunnerSupport | null {
    if (!releases.length) return null;
    const newer = releases.filter(({ version }) => compareVersions(version, installed) > 0);
    if (!newer.length) return { state: 'current', latest: installed, deadline: null };
    const latest = newer.reduce((best, release) => (compareVersions(release.version, best.version) > 0 ? release : best));
    const deadline = Math.min(...newer.map(({ publishedAt }) => Date.parse(publishedAt))) + supportDays * day;
    const own = releases.find(({ version }) => version === installed);
    const behind = !own || Date.parse(latest.publishedAt) - Date.parse(own.publishedAt) > staleAfterDays * day;
    const downloading = latest.sha256 && Date.parse(now) > deadline - downloadLeadDays * day;
    return {
        state: downloading ? 'downloading' : Date.parse(now) > deadline ? 'unsupported' : behind ? 'behind' : 'current',
        latest: latest.version,
        deadline: new Date(deadline).toISOString(),
    };
}

export function runnerDownload(
    installed: string,
    releases: readonly RunnerRelease[],
    now: string,
    unclaimedMinutes: number
): RunnerDownload | undefined {
    const support = runnerSupport(installed, releases, now);
    if (support?.state !== 'downloading') return;
    const { sha256 } = releases.find(({ version }) => version === support.latest)!;
    return { version: support.latest, sha256: sha256!, seconds: Math.round(unclaimedMinutes * 60 * downloadShareOfUnclaimed) };
}
