import { z } from 'zod';
import { claimedLaunches, result, runKey, type Launch, type PullRequest, type Records, type Result, type Snapshot } from './activity';
import type { Job } from './proof';

export const filterSchema = z.object({ repo: z.string().optional(), branch: z.string().optional(), pr: z.number().optional() });

export type Filter = z.infer<typeof filterSchema>;

export type JobMatch = Readonly<{ job: Job; launch: Launch | undefined; pullRequest: PullRequest | undefined; result: Result }>;

export type JobGroup = Readonly<{
    key: string;
    repository: string;
    branch: string;
    pullRequest: PullRequest | undefined;
    count: number;
    failed: number;
    last: Result;
}>;

export function filterLabel({ repo, branch, pr }: Filter): string | null {
    const suffix = repo ? ` in ${repo}` : '';
    if (pr !== undefined) return `PR #${pr}${suffix}`;
    if (branch) return `Branch: ${branch}${suffix}`;
    return repo ? `Repository: ${repo}` : null;
}

export function filterRecords({ jobs, launches, runs }: Snapshot, { repo, branch, pr }: Filter): Records {
    return {
        jobs: jobs.filter(
            (job) =>
                (!repo || job.repository === repo) &&
                (!branch || job.branch === branch) &&
                (pr === undefined || runs[runKey(job)].pullRequest?.number === pr)
        ),
        launches,
    };
}

function group(matches: readonly JobMatch[], keyOf: (match: JobMatch) => string | null): JobGroup[] {
    const groups = new Map<string, JobGroup>();
    for (const match of matches) {
        const key = keyOf(match);
        if (key === null) continue;
        const current = groups.get(key);
        groups.set(key, {
            key,
            repository: match.job.repository,
            branch: match.job.branch,
            pullRequest: match.pullRequest,
            count: (current?.count ?? 0) + 1,
            failed: (current?.failed ?? 0) + Number(match.result === 'Job failed'),
            last: current?.last ?? match.result,
        });
    }
    return [...groups.values()];
}

export function jobMatches({ jobs, launches, runs }: Pick<Snapshot, 'jobs' | 'launches' | 'runs'>): JobMatch[] {
    const claimed = claimedLaunches(launches);
    return jobs
        .flatMap((job): JobMatch[] => {
            const launch = claimed.get(job.id);
            return launch || job.status === 'completed'
                ? [{ job, launch, pullRequest: runs[runKey(job)].pullRequest, result: result(job, launch) }]
                : [];
        })
        .reverse();
}

export function searchIndex(snapshot: Snapshot) {
    const matches = jobMatches(snapshot);
    return {
        jobs: matches,
        pullRequests: group(matches, ({ job, pullRequest }) => (pullRequest ? `${job.repository}#${pullRequest.number}` : null)),
        branches: group(matches, ({ job }) => `${job.repository}:${job.branch}`),
    };
}

export const searchLimits = { pullRequests: 5, branches: 5, jobs: 8 };

export type SearchResults = Readonly<{ jobs: JobMatch[]; pullRequests: JobGroup[]; branches: JobGroup[] }>;

export const searchTerms = (query: string) =>
    query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((text) => ({ text, number: /^#?\d+$/.test(text) ? text.replace('#', '') : null }));

const hasNumber = (pullRequest: PullRequest | undefined, number: string | null) =>
    pullRequest !== undefined && number !== null && String(pullRequest.number).startsWith(number);

const contains = (term: string, values: readonly (string | undefined)[]) => values.some((value) => value?.toLowerCase().includes(term));

export function search({ jobs, pullRequests, branches }: ReturnType<typeof searchIndex>, query: string) {
    const terms = searchTerms(query);
    const every = (test: (term: (typeof terms)[number]) => boolean) => terms.every(test);
    return {
        pullRequests: pullRequests
            .filter(({ repository, branch, pullRequest }) =>
                every(({ text, number }) => hasNumber(pullRequest, number) || contains(text, [repository, branch, pullRequest?.title]))
            )
            .slice(0, searchLimits.pullRequests),
        branches: branches
            .filter(({ repository, branch }) => every(({ text }) => contains(text, [repository, branch])))
            .slice(0, searchLimits.branches),
        jobs: jobs
            .filter(({ job, pullRequest }) =>
                every(
                    ({ text, number }) =>
                        hasNumber(pullRequest, number) ||
                        (text.length >= 4 && job.headSha.startsWith(text)) ||
                        contains(text, [job.repository, job.branch, job.name, job.workflowName, job.displayTitle, pullRequest?.title])
                )
            )
            .slice(0, searchLimits.jobs),
    };
}
