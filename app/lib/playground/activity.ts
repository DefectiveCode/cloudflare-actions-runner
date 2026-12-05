import type { Bucket, Change, Health, Installation, Spending } from '../activity';
import type { Limits } from '../limits';
import type { ProductUpdate } from '../product';
import type { HistoryRows } from '../search';
import { job, launch, longJob, pullRequest } from './jobs';
import { day, iso, longBranch, longRepository, longTitle, now, sha } from './names';

export const limits: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null };

export const timeZone = 'America/Argentina/ComodRivadavia';

const bucket = (at: string, changes: Partial<Bucket> = {}): Bucket => ({
    at,
    run: 0,
    succeeded: 0,
    failed: 0,
    canceled: 0,
    problems: 0,
    cost: 0,
    ...changes,
});

const mix = (index: number, scale = 1): Partial<Bucket> => {
    const succeeded = ((index * 7) % 11) * scale;
    const failed = (index % 3) * scale;
    const problems = index % 5 === 0 ? scale : 0;
    return { run: succeeded + failed, succeeded, failed, problems, canceled: index % 4, cost: (succeeded + failed + problems) * 0.07 };
};

const days = (count: number, make: (index: number) => Partial<Bucket>) =>
    Array.from({ length: count }, (_, index) => bucket(iso((count - 1 - index) * day), make(index)));

export const series = {
    week: days(7, (index) => mix(index + 1)),
    month: days(30, (index) => mix(index)),
    empty: days(7, () => ({})),
    single: days(1, () => mix(3)),
    hours: Array.from({ length: 24 }, (_, index) =>
        bucket(new Date(now - (now % 3_600_000) - (23 - index) * 3_600_000).toISOString(), index > 7 && index < 19 ? mix(index) : {})
    ),
    spike: days(30, (index) => (index === 21 ? mix(7, 4000) : mix(index))),
    tiny: days(7, (index) => (index === 3 ? { run: 1, succeeded: 1, cost: 0.0004 } : {})),
};

const change = (index: number, changes: Partial<Change> = {}): Change => ({
    key: `change-${index}`,
    repoId: 1,
    repository: 'acme/widgets',
    branch: `feat/change-${index}`,
    pullRequest: index % 4 === 3 ? undefined : { number: 400 + index, title: `Change number ${index}` },
    sha,
    runId: 900 + index,
    workflows: 1 + (index % 3),
    activeAt: iso(index * 3600),
    seconds: 40 + index * 37,
    outcome: (['Succeeded', 'Failed', 'Running'] as const)[index % 3],
    ...changes,
});

const jobRows = (count: number) =>
    Array.from({ length: count }, (_, index) => {
        const conclusion = ['success', 'failure', 'cancelled'][index % 3];
        const own = job({
            name: `test (${index + 1})`,
            conclusion,
            createdAt: iso(index * 900 + 300),
            startedAt: iso(index * 900 + 280),
            completedAt: iso(index * 900 + 100),
        });
        return {
            job: own,
            launch: launch(own, { stopReason: index % 7 === 6 ? 'lost' : 'completed' }),
            pullRequest: index % 2 ? pullRequest : undefined,
        };
    });

const rows = (changes: Change[], jobs: ReturnType<typeof jobRows> = []): HistoryRows => ({ view: 'pulls', snapshotAt: iso(), changes, jobs });

const longOwn = job(longJob({ completedAt: iso(0), startedAt: iso(359_999), createdAt: iso(360_000) }));

export const history = {
    typical: rows(
        Array.from({ length: 4 }, (_, index) => change(index)),
        jobRows(4)
    ),
    many: rows(
        Array.from({ length: 37 }, (_, index) => change(index)),
        jobRows(37)
    ),
    empty: rows([]),
    long: rows(
        [
            change(1, { repository: longRepository, branch: longBranch, pullRequest: { number: 1234567, title: longTitle }, seconds: 9_999_999 }),
            change(3, { repository: longRepository, branch: longBranch, pullRequest: undefined, workflows: 240 }),
        ],
        [{ job: longOwn, launch: launch(longOwn, { profile: 'standard-4' }), pullRequest: { number: 1234567, title: longTitle } }]
    ),
};

export const health: Record<'needs_setup' | 'connected' | 'verified', Health> = {
    needs_setup: { status: 'needs_setup', lastEventAt: null },
    connected: { status: 'connected', lastEventAt: iso(45) },
    verified: { status: 'verified', lastEventAt: iso(120) },
};

export function installation(changes: Partial<Installation> = {}): Installation {
    return {
        organization: 'acme',
        appSlug: 'acme-runners',
        repositories: ['acme/api', 'acme/website'],
        lastJobs: { 'acme/api': iso(3600) },
        update: null,
        runnerVersion: '2.338.2',
        runnerDownload: null,
        runnerSupport: { state: 'current', latest: '2.338.2', deadline: null },
        ...changes,
    };
}

const support = (state: 'behind' | 'downloading' | 'unsupported'): Installation['runnerSupport'] => ({
    state,
    latest: '2.339.0',
    deadline: iso({ behind: -30 * day, downloading: -10 * day, unsupported: day }[state]),
    download: state === 'downloading' ? '2.339.0' : undefined,
});

export const versions: readonly (readonly [string, Installation])[] = [
    ['Up to date', installation()],
    ['Up to date, newer release out', installation({ runnerSupport: { state: 'current', latest: '2.339.0', deadline: iso(-60 * day) } })],
    ['Update available', installation({ runnerSupport: support('behind') })],
    ['Downloading at start', installation({ runnerSupport: support('downloading') })],
    ['Download failed', installation({ runnerSupport: support('downloading'), runnerDownload: { version: '2.339.0', downloaded: false } })],
    ['No longer supported', installation({ runnerSupport: support('unsupported') })],
    ['Release not checked yet', installation({ runnerSupport: null, repositories: [], lastJobs: {} })],
];

export const manyRepositories = installation({
    organization: 'acme-platform-engineering-and-developer-experience',
    repositories: [longRepository, ...Array.from({ length: 40 }, (_, index) => `acme/service-${index + 1}`)],
    lastJobs: { [longRepository]: iso(40 * day) },
    runnerVersion: '2.338.2-preview.20261204.1+build.998877',
});

export const spending = (spent: number, cap = 25): Spending => ({ cap, spent, resetsAt: iso(-12 * day) });

export const updates: readonly ProductUpdate[] = [
    { current: '1.0.0', latest: '1.1.0', url: 'https://github.com/DefectiveCode', repository: 'acme/runners' },
    { current: '1.0.0', latest: '12.40.118-beta.7', url: 'https://github.com/DefectiveCode', repository: null },
];
