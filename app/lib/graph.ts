import { maxBy } from 'es-toolkit';
import type { PullRequest } from './activity';

export type NodeKind = 'job' | 'matrix' | 'reusable';

export type NodeDefinition = Readonly<{ id: string; name: string; pattern?: string; needs: readonly string[]; kind: NodeKind }>;

export type Artifact = Readonly<{ id: number; name: string; bytes: number; expired: boolean; expiresAt: string | null }>;

export type GraphStep = Readonly<{
    number: number;
    name: string;
    status: string;
    conclusion: string | null;
    startedAt: string | null;
    completedAt: string | null;
}>;

export type GraphJob = Readonly<{
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    startedAt: string | null;
    completedAt: string | null;
    htmlUrl: string;
    runnerName: string | null;
    steps: readonly GraphStep[];
}>;

export type GraphNode = Readonly<{
    id: string;
    name: string;
    needs: readonly string[];
    kind: NodeKind;
    status: string;
    conclusion: string | null;
    startedAt: string | null;
    completedAt: string | null;
    jobs: readonly GraphJob[];
}>;

export const artifactPattern = /^\/artifacts\/(\d+)\/(\d+)$/;
export const artifactPath = (repoId: number, artifactId: number) => `/artifacts/${repoId}/${artifactId}`;

export type RunGraph = Readonly<{
    repository: string;
    run: Readonly<{
        id: number;
        attempt: number;
        workflow: string;
        title: string;
        status: string;
        conclusion: string | null;
        branch: string;
        sha: string;
        htmlUrl: string;
    }>;
    pullRequest: PullRequest | undefined;
    nodes: readonly GraphNode[];
    unplaced: readonly GraphJob[];
    reason: string | null;
}>;

const conclusionPrecedence = ['failure', 'timed_out', 'startup_failure', 'cancelled', 'action_required', 'success'];

function rank({ name, pattern, kind }: NodeDefinition, job: string) {
    const tier = (value: number, length: number) => value * 10_000 + length;
    if (job === name) return tier(3, 0);
    const prefixes = { job: [], matrix: [`${name} (`], reusable: [`${name} / `, `${name} (`] }[kind];
    if (prefixes.some((prefix) => job.startsWith(prefix))) return tier(2, name.length);
    const suffix = kind === 'reusable' ? '(?: \\(.*\\))? / .*' : '';
    return pattern && new RegExp(`^${pattern}${suffix}$`).test(job) ? tier(1, pattern.replaceAll('.*', '').length) : 0;
}

function aggregate(jobs: readonly GraphJob[], runCompleted: boolean) {
    const times = (key: 'startedAt' | 'completedAt') => jobs.flatMap((job) => job[key] ?? []).sort();
    const unfinished = jobs.filter((job) => job.status !== 'completed');
    const done = jobs.length > 0 && unfinished.length === 0;
    return {
        status: !jobs.length
            ? runCompleted
                ? 'not_run'
                : 'waiting'
            : done
              ? 'completed'
              : (unfinished.find((job) => job.status === 'in_progress') ?? unfinished[0]).status,
        conclusion: done
            ? (conclusionPrecedence.find((conclusion) => jobs.some((job) => job.conclusion === conclusion)) ?? jobs[0].conclusion)
            : null,
        startedAt: times('startedAt')[0] ?? null,
        completedAt: done ? (times('completedAt').at(-1) ?? null) : null,
    };
}

export function buildGraph(definitions: readonly NodeDefinition[], jobs: readonly GraphJob[], runCompleted: boolean) {
    const placed = Map.groupBy(jobs, (job) => {
        const best = maxBy(definitions, (definition) => rank(definition, job.name));
        return best && rank(best, job.name) ? best.id : null;
    });
    const nodes = definitions.map(({ id, name, needs, kind }): GraphNode => {
        const own = placed.get(id) ?? [];
        return { id, name, needs, kind, ...aggregate(own, runCompleted), jobs: own };
    });
    return { nodes, unplaced: placed.get(null) ?? [] };
}
