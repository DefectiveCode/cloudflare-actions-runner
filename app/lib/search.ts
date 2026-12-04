import { z } from 'zod';
import { claimedLaunches, result, runKey, type Change, type Launch, type PullRequest, type Records, type Result, type Snapshot } from './activity';
import type { Job } from './proof';

export const historyViews = [
    ['pulls', 'Pull requests'],
    ['jobs', 'Jobs'],
] as const;

export type HistoryView = (typeof historyViews)[number][0];

const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

export const filterSchema = z.object({
    repo: optional(z.string()),
    branch: optional(z.string()),
    pr: optional(z.number()),
    view: optional(z.enum(['pulls', 'jobs'])),
    outcome: optional(z.array(z.string())),
    page: optional(z.number().int().positive()),
    show: optional(z.enum(['running', 'pending'])),
    group: optional(z.enum(['job'])),
});

export const runSearchSchema = z.object({ node: optional(z.coerce.string()), job: optional(z.coerce.number()) });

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
