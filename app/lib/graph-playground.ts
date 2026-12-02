import { buildGraph, withStarting, type DisplayState, type GraphJob, type GraphNode, type NodeDefinition, type RunGraph } from './graph';

export const mockDefinitions: readonly (NodeDefinition & { jobs: readonly string[] })[] = [
    { id: 'setup', name: 'setup', kind: 'job', needs: [], jobs: ['setup'] },
    { id: 'build', name: 'build', kind: 'job', needs: ['setup'], jobs: ['build'] },
    { id: 'test', name: 'test', kind: 'matrix', needs: ['setup'], jobs: ['test (a, 1)', 'test (a, 2)', 'test (b, 1)', 'test (b, 2)'] },
    { id: 'skipped', name: 'skipped', kind: 'job', needs: ['setup'], jobs: ['skipped'] },
    { id: 'call', name: 'call', kind: 'reusable', needs: ['setup'], jobs: ['call / first', 'call / second'] },
    { id: 'lint', name: 'lint', kind: 'job', needs: ['setup'], jobs: ['lint'] },
    { id: 'docs', name: 'docs', kind: 'job', needs: ['setup'], jobs: ['docs'] },
    { id: 'report', name: 'report', kind: 'job', needs: ['lint'], jobs: ['report'] },
    { id: 'deploy', name: 'deploy', kind: 'job', needs: ['build', 'test', 'call'], jobs: ['deploy'] },
];

export type MockJob = Readonly<{ state: DisplayState; startedAt: string | null; completedAt: string | null }>;

export type MockRun = Readonly<Record<string, MockJob>>;

const jobNames = mockDefinitions.flatMap(({ jobs }) => jobs);
const finished: readonly DisplayState[] = ['succeeded', 'failed', 'canceled', 'skipped'];
const conclusions: Partial<Record<DisplayState, string>> = { succeeded: 'success', failed: 'failure', canceled: 'cancelled', skipped: 'skipped' };

export function setStates(run: MockRun, changes: Readonly<Record<string, DisplayState>>, now = new Date().toISOString()): MockRun {
    const next = Object.entries(changes).map(([name, state]): [string, MockJob] => {
        const startedAt = state === 'running' || (finished.includes(state) && state !== 'skipped') ? (run[name]?.startedAt ?? now) : null;
        return [name, { state, startedAt, completedAt: finished.includes(state) ? now : null }];
    });
    return { ...run, ...Object.fromEntries(next) };
}

export const everyNode = (id: string, state: DisplayState) =>
    Object.fromEntries(mockDefinitions.find((definition) => definition.id === id)!.jobs.map((name) => [name, state]));

export const initialRun = () => setStates({}, Object.fromEntries(jobNames.map((name) => [name, 'waiting' as const])));

export const timeline: readonly Readonly<Record<string, DisplayState>>[] = [
    { setup: 'queued' },
    { setup: 'starting' },
    { setup: 'running' },
    {
        setup: 'succeeded',
        build: 'queued',
        ...everyNode('test', 'queued'),
        skipped: 'skipped',
        'call / first': 'queued',
        lint: 'queued',
        docs: 'queued',
    },
    { build: 'starting', 'test (a, 1)': 'starting', 'test (a, 2)': 'starting', lint: 'starting' },
    { build: 'running', 'test (a, 1)': 'running', lint: 'running', 'call / first': 'starting', docs: 'starting' },
    { 'test (a, 2)': 'running', 'call / first': 'running', 'test (b, 1)': 'starting', docs: 'running' },
    { lint: 'failed', report: 'not_run', 'test (b, 1)': 'running' },
    { 'test (a, 1)': 'succeeded', 'test (b, 2)': 'starting', docs: 'succeeded' },
    { build: 'succeeded', 'call / first': 'succeeded', 'call / second': 'queued', 'test (b, 2)': 'running' },
    { 'call / second': 'running', 'test (a, 2)': 'succeeded' },
    { 'test (b, 1)': 'succeeded', 'test (b, 2)': 'succeeded' },
    { 'call / second': 'succeeded' },
    { deploy: 'queued' },
    { deploy: 'starting' },
    { deploy: 'running' },
    { deploy: 'succeeded' },
];

export const everyState: Readonly<Record<string, DisplayState>> = {
    setup: 'succeeded',
    build: 'running',
    ...everyNode('test', 'canceled'),
    skipped: 'skipped',
    ...everyNode('call', 'starting'),
    lint: 'failed',
    docs: 'queued',
    report: 'not_run',
    deploy: 'waiting',
};

const status = (state: DisplayState) => (state === 'running' ? 'in_progress' : finished.includes(state) ? 'completed' : 'queued');

export function mockNodes(run: MockRun): readonly GraphNode[] {
    const starting = new Set<number>();
    const nodes = mockDefinitions.flatMap(({ jobs: names, ...definition }) => {
        const jobs = names.flatMap((name): GraphJob[] => {
            const { state, startedAt, completedAt } = run[name];
            if (state === 'waiting' || state === 'not_run') return [];
            const id = jobNames.indexOf(name) + 1;
            if (state === 'starting') starting.add(id);
            const link = { htmlUrl: 'https://github.com', runnerName: null, steps: [] };
            return [{ id, name, status: status(state), conclusion: conclusions[state] ?? null, startedAt, completedAt, ...link }];
        });
        return buildGraph([definition], jobs, run[names[0]].state === 'not_run').nodes;
    });
    return withStarting({ nodes, unplaced: [] } as unknown as RunGraph, starting).nodes;
}
