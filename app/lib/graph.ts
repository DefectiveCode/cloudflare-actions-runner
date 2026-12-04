import { maxBy } from 'es-toolkit';
import { conclusions, type PullRequest } from './activity';
import type { Estimate } from './estimate';
import { rerunConclusions } from './jobs';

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
    estimate?: Estimate;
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

const conclusionPrecedence = [...rerunConclusions, 'action_required', 'success'];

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

export const stateLabels = {
    running: 'Running',
    starting: 'Starting',
    failed: 'Failed',
    queued: 'Queued',
    waiting: 'Waiting',
    succeeded: 'Succeeded',
    canceled: 'Canceled',
    skipped: 'Skipped',
    not_run: 'Not run',
};

export type DisplayState = keyof typeof stateLabels;

export const displayStates = Object.keys(stateLabels) as DisplayState[];

export function displayState({ status, conclusion }: { status: string; conclusion: string | null }): DisplayState {
    if (status === 'completed') {
        if (conclusion === 'skipped') return 'skipped';
        const result = conclusions[conclusion!];
        return result === 'Succeeded' ? 'succeeded' : result === 'Job failed' ? 'failed' : 'canceled';
    }
    if (status === 'in_progress') return 'running';
    return status === 'starting' || status === 'waiting' || status === 'not_run' ? status : 'queued';
}

export const preferredJob = (jobs: readonly GraphJob[]) =>
    jobs.find((job) => displayState(job) === 'failed') ?? jobs.find(({ status }) => status === 'in_progress') ?? jobs[0];

export const childName = (node: Pick<GraphNode, 'name'>, { name }: Pick<GraphJob, 'name'>) =>
    (name.startsWith(`${node.name} `) && name.slice(node.name.length).replace(/^\s*(\/\s*)?/, '')) || name;

export const nodeState = (node: GraphNode): DisplayState => (node.jobs.some((job) => displayState(job) === 'failed') ? 'failed' : displayState(node));

export const edgeState = (node: GraphNode): DisplayState =>
    ['running', 'starting', 'queued'].includes(displayState(node)) ? displayState(node) : nodeState(node);

export function runState(run: { status: string; conclusion: string | null }, jobs: readonly { status: string; conclusion: string | null }[]) {
    const states = new Set(jobs.map(displayState));
    if (states.has('running')) return { status: 'in_progress', conclusion: null };
    if (states.has('starting')) return { status: 'starting', conclusion: null };
    return { status: run.status, conclusion: run.conclusion };
}

export function withStarting(graph: RunGraph, starting: ReadonlySet<number>): RunGraph {
    const mark = (job: GraphJob) => (job.status === 'queued' && starting.has(job.id) ? { ...job, status: 'starting' } : job);
    return {
        ...graph,
        unplaced: graph.unplaced.map(mark),
        nodes: graph.nodes.map((node) => {
            const jobs = node.jobs.map(mark);
            const status = node.status === 'queued' && jobs.some((job) => job.status === 'starting') ? 'starting' : node.status;
            return { ...node, jobs, status };
        }),
    };
}
