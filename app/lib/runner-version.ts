export type RunnerRelease = Readonly<{ version: string; publishedAt: string }>;

export type RunnerSupport = Readonly<{ state: 'current' | 'behind' | 'unsupported'; latest: string; deadline: string | null }>;

export const staleAfterDays = 7;
export const supportDays = 63;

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
    return {
        state: Date.parse(now) > deadline ? 'unsupported' : behind ? 'behind' : 'current',
        latest: latest.version,
        deadline: new Date(deadline).toISOString(),
    };
}
