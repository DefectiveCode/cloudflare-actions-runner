import { z } from 'zod';
import { claimedLaunches, result, runKey, type Change, type Launch, type PullRequest, type Records, type Result, type Snapshot } from './activity';
import type { Job } from './proof';

export const historyViews = [
    ['pulls', 'Pull requests'],
    ['jobs', 'Jobs'],
] as const;

export type HistoryView = (typeof historyViews)[number][0];

export const filterSchema = z.object({
    repo: z.string().optional(),
    branch: z.string().optional(),
    pr: z.number().optional(),
    view: z.enum(['pulls', 'jobs']).optional(),
    outcome: z.array(z.string()).optional(),
    page: z.number().int().positive().optional(),
    show: z.enum(['running', 'pending']).optional(),
    group: z.enum(['job']).optional(),
});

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

export function filterChanges(changes: readonly Change[], { repo, branch, pr }: Filter): Change[] {
    return changes.filter(
        (change) =>
            (!repo || change.repository === repo) && (!branch || change.branch === branch) && (pr === undefined || change.pullRequest?.number === pr)
    );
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

export const searchLimits = { pullRequests: 5, branches: 5, jobs: 8 };

export const searchSchema = z.object({ query: z.string().max(100) });

export type SearchResults = Readonly<{ jobs: JobMatch[]; pullRequests: JobGroup[]; branches: JobGroup[] }>;

export const searchTerms = (query: string) =>
    query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((text) => ({ text, number: /^#?\d+$/.test(text) ? text.replace('#', '') : null }));
