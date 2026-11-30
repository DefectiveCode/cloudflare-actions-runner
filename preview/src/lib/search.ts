import { z } from 'zod';
import { claimedLaunches, result, type Launch, type PullRequest, type Records, type Result, type Snapshot } from './activity';
import type { Job } from '../../proof';

export const filterSchema = z.object({ repo: z.string().optional(), branch: z.string().optional(), pr: z.number().optional() });

export type Filter = z.infer<typeof filterSchema>;

export type JobMatch = Readonly<{ job: Job; launch: Launch; pullRequest: PullRequest | undefined; result: Result }>;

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
                (pr === undefined || runs[job.runId].pullRequest?.number === pr)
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
            failed: (current?.failed ?? 0) + Number(match.job.conclusion === 'failure'),
            last: current?.last ?? match.result,
        });
    }
    return [...groups.values()];
}

export function searchIndex({ jobs, launches, runs }: Snapshot) {
    const claimed = claimedLaunches(launches);
    const matches = jobs
        .flatMap((job): JobMatch[] => {
            const launch = claimed.get(job.id);
            return launch ? [{ job, launch, pullRequest: runs[job.runId].pullRequest, result: result(job, launch) }] : [];
        })
        .reverse();
    return {
        jobs: matches,
        pullRequests: group(matches, ({ job, pullRequest }) => (pullRequest ? `${job.repository}#${pullRequest.number}` : null)),
        branches: group(matches, ({ job }) => `${job.repository}:${job.branch}`),
    };
}

const hasNumber = (pullRequest: PullRequest | undefined, term: string) =>
    pullRequest !== undefined && /^#?\d+$/.test(term) && String(pullRequest.number).startsWith(term.replace('#', ''));

const contains = (term: string, values: readonly (string | undefined)[]) => values.some((value) => value?.toLowerCase().includes(term));

export function search({ jobs, pullRequests, branches }: ReturnType<typeof searchIndex>, query: string) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const every = (test: (term: string) => boolean) => terms.every(test);
    return {
        pullRequests: pullRequests
            .filter(({ repository, branch, pullRequest }) =>
                every((term) => hasNumber(pullRequest, term) || contains(term, [repository, branch, pullRequest?.title]))
            )
            .slice(0, 5),
        branches: branches.filter(({ repository, branch }) => every((term) => contains(term, [repository, branch]))).slice(0, 5),
        jobs: jobs
            .filter(({ job, pullRequest }) =>
                every(
                    (term) =>
                        hasNumber(pullRequest, term) ||
                        (term.length >= 4 && job.headSha.startsWith(term)) ||
                        contains(term, [job.repository, job.branch, job.name, job.workflowName, pullRequest?.title])
                )
            )
            .slice(0, 8),
    };
}
