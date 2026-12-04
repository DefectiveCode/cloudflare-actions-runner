import { afterEach, beforeAll, afterAll, expect, spyOn, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import {
    buildGraph,
    displayState,
    edgeState,
    nodeState,
    runState,
    withStarting,
    type GraphJob,
    type NodeDefinition,
    type RunGraph,
} from '../app/lib/graph';
import { connectGitHub } from '../app/server/github';
import { readRunGraph } from '../app/server/run-graph';
import type { TestCoordinator } from './fixture';
import { fakeGitHub, privateKey } from './github-api';
import { installationId, repository, workflowRun } from './payloads';
import { bundle, coordinator, start } from './runtime';
import final from './fixtures/job-graph-jobs.json';
import snapshots from './fixtures/job-graph-snapshots.json';

const workflow = await Bun.file(`${import.meta.dirname}/fixtures/job-graph-workflow.yml`).text();

let runtime: Miniflare;
let fetched: ReturnType<typeof spyOn> | undefined;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    await runtime.ready;
});
afterAll(() => runtime.dispose());
afterEach(() => fetched?.mockRestore());

type ApiJob = (typeof final.jobs)[number];

const midRun = (index: number) =>
    snapshots[index].rows.map((row): ApiJob => {
        const [id, name, status, conclusion, startedAt] = row.split('|');
        const job = final.jobs.find((candidate) => candidate.id === Number(id))!;
        return {
            ...job,
            name,
            status,
            conclusion: conclusion === 'null' ? null : conclusion,
            started_at: startedAt,
            completed_at: status === 'completed' ? job.completed_at : null,
        } as ApiJob;
    });

type Served = { jobs?: ApiJob[]; status?: string; sha: string; content?: string; contents?: number; starting?: number[] };

let signalled = 0;

async function github({ starting = [], jobs = final.jobs, status = 'completed', sha, content = workflow, contents = 200 }: Served) {
    const fake = fakeGitHub();
    const calls: string[] = [];
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        calls.push(url.pathname);
        const respond = async () => {
            if (url.pathname.endsWith('/actions/runs/7')) {
                return Response.json({
                    id: 7,
                    run_attempt: 1,
                    run_number: 3,
                    name: 'Probe Graph',
                    display_title: 'Probe job graph workflows',
                    status,
                    conclusion: status === 'completed' ? 'success' : null,
                    event: 'push',
                    path: '.github/workflows/probe-graph.yml@refs/heads/probe/job-graph',
                    head_branch: 'probe/job-graph',
                    head_sha: sha,
                    html_url: 'https://github.com/run',
                });
            }
            if (url.pathname.endsWith('/actions/runs/7/jobs')) {
                const page = Number(url.searchParams.get('page') ?? 1);
                const next = page * 4 < jobs.length ? { link: `<${url.origin}${url.pathname}?page=${page + 1}>; rel="next"` } : undefined;
                return Response.json({ total_count: jobs.length, jobs: jobs.slice((page - 1) * 4, page * 4) }, { headers: next });
            }
            if (url.pathname.includes('/contents/')) {
                return contents === 200
                    ? new Response(content, { headers: { 'content-type': 'application/vnd.github.raw+json; charset=utf-8' } })
                    : Response.json({ message: 'Resource not accessible by integration' }, { status: contents });
            }
            return fake.handle(new Request(input, init));
        };
        return Object.defineProperty(await respond(), 'url', { value: input });
    }) as typeof fetch);
    const client = await connectGitHub({ appId: 7, privateKey: privateKey('pkcs8'), installationId: 99 }).octokit();
    const first = ++signalled * 1000;
    const read = (since = first) =>
        readRunGraph(client, { repository: repository.full_name, runId: 7, since, pullRequest: undefined, starting, estimates: {} });
    return { read, calls };
}

const states = ({ nodes }: RunGraph) => nodes.map(({ id, status, conclusion, jobs }) => [id, conclusion ?? status, jobs.length]);

test('the probe run places every job on the node that declares it, across pages', async () => {
    const { read, calls } = await github({ sha: 'finished' });
    const graph = await read();
    expect(graph.reason).toBeNull();
    expect(graph.unplaced).toEqual([]);
    expect(graph.nodes.map(({ id, name, kind, needs }) => [id, name, kind, needs])).toEqual([
        ['setup', 'setup', 'job', []],
        ['build', 'Build probe/job-graph', 'job', ['setup']],
        ['test', 'test', 'matrix', ['setup']],
        ['skipped', 'skipped', 'job', ['setup']],
        ['call', 'call', 'reusable', ['setup']],
        ['deploy', 'deploy', 'job', ['build', 'test', 'call']],
    ]);
    expect(states(graph)).toEqual([
        ['setup', 'success', 1],
        ['build', 'success', 1],
        ['test', 'success', 4],
        ['skipped', 'skipped', 1],
        ['call', 'success', 2],
        ['deploy', 'success', 1],
    ]);
    expect(graph.nodes[3]).toMatchObject({ id: 'skipped', startedAt: null, jobs: [{ conclusion: 'skipped', startedAt: null }] });
    await read();
    expect(calls.filter((path) => path.includes('/contents/'))).toHaveLength(1);
});

test('mid-run, jobs GitHub has not listed wait and queued jobs report no start time', async () => {
    const { read } = await github({ sha: 'mid', jobs: midRun(4), status: 'in_progress' });
    const graph = await read();
    expect(states(graph)).toEqual([
        ['setup', 'success', 1],
        ['build', 'in_progress', 1],
        ['test', 'in_progress', 4],
        ['skipped', 'skipped', 1],
        ['call', 'queued', 1],
        ['deploy', 'waiting', 0],
    ]);
    expect(graph.nodes[4].startedAt).toBeNull();
});

test('a node that never got a job reads as not run once the run completes', async () => {
    const { read } = await github({ sha: 'cancelled', jobs: midRun(0) });
    expect(states(await read()).slice(1)).toEqual(['build', 'test', 'skipped', 'call', 'deploy'].map((id) => [id, 'not_run', 0]));
});

test('a refused workflow file degrades to a flat job list and is retried', async () => {
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    const { read, calls } = await github({ sha: 'refused', contents: 403 });
    const graph = await read();
    expect(graph.nodes).toEqual([]);
    expect(graph.unplaced.map(({ name }) => name)).toEqual(final.jobs.map(({ name }) => name));
    expect(graph.reason).toContain('read access to Contents');
    await read();
    expect(calls.filter((path) => path.includes('/contents/'))).toHaveLength(2);
    expect(calls.filter((path) => path.endsWith('/access_tokens')).length).toBeGreaterThanOrEqual(1);
    logged.mockRestore();
});

test('a workflow file that does not parse degrades to a flat job list', async () => {
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    const { read } = await github({ sha: 'broken', content: 'jobs: [' });
    const graph = await read();
    expect(graph.nodes).toEqual([]);
    expect(graph.unplaced).toHaveLength(10);
    expect(graph.reason).toBe('The workflow file could not be drawn as a job graph.');
    logged.mockRestore();
});

test('names that depend on matrix values still match their jobs', async () => {
    const content = `on: push
jobs:
  unit:
    name: Unit \${{ matrix.php }} on \${{ github.ref_name }}
    strategy:
      matrix:
        php: [8]
    runs-on: x
    steps:
      - run: ok
`;
    const jobs = ['Unit 8.3 on probe/job-graph', 'Unit 8.4 on probe/job-graph', 'Lint'].map((name, id) => ({ ...final.jobs[0], id, name }));
    const { read } = await github({ sha: 'named', content, jobs });
    const graph = await read();
    expect(graph.nodes[0]).toMatchObject({ name: 'Unit … on probe/job-graph', kind: 'matrix', conclusion: 'success' });
    expect(graph.nodes[0].jobs.map(({ id }) => id)).toEqual([0, 1]);
    expect(graph.unplaced.map(({ name }) => name)).toEqual(['Lint']);
});

test('exact names win over prefixes, and each prefix belongs to its own kind of node', () => {
    const define = (id: string, kind: NodeDefinition['kind'], name = id): NodeDefinition => ({ id, name, kind, needs: [] });
    const definitions = [define('build', 'matrix'), define('linux', 'job', 'build (linux)'), define('call', 'reusable'), define('lint', 'job')];
    const jobs = ['build (linux)', 'build (mac)', 'call (a) / test', 'call / test', 'lint (x)', 'lint / x'].map(
        (name, id) => ({ id, name, status: 'completed', conclusion: id === 1 ? 'failure' : 'success' }) as GraphJob
    );
    const { nodes, unplaced } = buildGraph(definitions, jobs, true);
    expect(nodes.map((node) => node.jobs.map(({ name }) => name))).toEqual([
        ['build (mac)'],
        ['build (linux)'],
        ['call (a) / test', 'call / test'],
        [],
    ]);
    expect(nodes[0].conclusion).toBe('failure');
    expect(unplaced.map(({ name }) => name)).toEqual(['lint (x)', 'lint / x']);
});

test('the repository and pull request come from our own records', async () => {
    const stub = (await coordinator(runtime, 'graph')) as unknown as TestCoordinator;
    await stub.recordRun('run', repository, { ...workflowRun, id: 7, display_title: 'Tidy up' } as never);
    expect(await stub.runSource(repository.id, 7)).toBeNull();
    await stub.install([repository.full_name]);
    expect(await stub.runSource(repository.id + 1, 7)).toBeNull();
    expect(await stub.runSource(repository.id, 7)).toMatchObject({
        repository: repository.full_name,
        pullRequest: { number: workflowRun.pull_requests[0].number, title: 'Tidy up' },
        credentials: { installationId },
    });
});

test('one response is shared for a few seconds, and a newer signal never reuses an older one', async () => {
    const { read, calls } = await github({ sha: 'shared' });
    const runs = () => calls.filter((path) => path.endsWith('/actions/runs/7')).length;
    await Promise.all([read(500_000), read(500_000)]);
    await read(500_000);
    expect(runs()).toBe(1);
    await read(500_001);
    expect(runs()).toBe(2);
    const later = spyOn(Date, 'now').mockReturnValue(Date.now() + 3_000);
    await read(500_001);
    later.mockRestore();
    expect(runs()).toBe(3);
});

test('the installation token is minted once across clients', async () => {
    const fake = fakeGitHub();
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) =>
        Object.defineProperty(await fake.handle(new Request(input, init)), 'url', { value: input })) as typeof fetch);
    const credentials = { appId: 4242, privateKey: privateKey('pkcs8'), installationId: 99 };
    for (let request = 0; request < 2; request++) {
        await (await connectGitHub(credentials).octokit()).request('GET /installation/repositories');
    }
    expect(fake.calls.filter(({ call }) => call.includes('access_tokens'))).toHaveLength(1);
});

test('every GitHub status reads as one display state, and our launching runners mark queued jobs as starting', async () => {
    const read = (status: string, conclusion: string | null = null) => displayState({ status, conclusion });
    expect(['queued', 'pending', 'requested', 'waiting', 'not_run', 'in_progress'].map((status) => read(status))).toEqual([
        'queued',
        'queued',
        'queued',
        'waiting',
        'not_run',
        'running',
    ]);
    expect(['success', 'neutral', 'failure', 'timed_out', 'cancelled', 'skipped'].map((conclusion) => read('completed', conclusion))).toEqual([
        'succeeded',
        'succeeded',
        'failed',
        'failed',
        'canceled',
        'skipped',
    ]);

    const { read: graph } = await github({ sha: 'starting', jobs: midRun(4), status: 'in_progress' });
    const before = await graph();
    const [first] = before.nodes[2].jobs.filter(({ status }) => status === 'queued');
    const call = before.nodes[4].jobs[0];
    const marked = withStarting(before, new Set([first.id, call.id, before.nodes[0].jobs[0].id]));
    expect(marked.nodes.map(({ status }) => status)).toEqual(['completed', 'in_progress', 'in_progress', 'completed', 'starting', 'waiting']);
    expect(marked.nodes[2].jobs.filter(({ status }) => status === 'starting').map(({ id }) => id)).toEqual([first.id]);
});

test('a matrix with a failed child keeps its incoming edge moving until every child has finished', () => {
    const jobs = (second: string, conclusion: string | null) =>
        [
            { id: 1, name: 'test (a)', status: 'completed', conclusion: 'failure' },
            { id: 2, name: 'test (b)', status: second, conclusion },
        ] as GraphJob[];
    const node = (second: string, conclusion: string | null = null) =>
        buildGraph([{ id: 'test', name: 'test', kind: 'matrix', needs: [] }], jobs(second, conclusion), false).nodes[0];
    expect([edgeState(node('in_progress')), nodeState(node('in_progress'))]).toEqual(['running', 'failed']);
    expect(edgeState(node('completed', 'success'))).toBe('failed');
});

test('a run with running or starting jobs reads that way even while GitHub calls it queued', async () => {
    const queued = { status: 'queued', conclusion: null };
    const running = { status: 'in_progress', conclusion: null };
    const starting = { status: 'starting', conclusion: null };
    expect(runState(queued, [queued, starting, running])).toEqual(running);
    expect(runState(queued, [queued, starting])).toEqual(starting);
    expect(runState(queued, [queued])).toEqual(queued);
    expect(runState({ status: 'completed', conclusion: 'failure' }, [{ status: 'completed', conclusion: 'success' }])).toEqual({
        status: 'completed',
        conclusion: 'failure',
    });

    const waiting = midRun(3);
    const [first] = waiting.filter(({ status }) => status === 'queued');
    const { read } = await github({ sha: 'launching', jobs: waiting, status: 'queued', starting: [first.id] });
    const graph = await read();
    expect(
        graph.nodes
            .flatMap(({ jobs }) => jobs)
            .filter(({ status }) => status === 'starting')
            .map(({ id }) => id)
    ).toEqual([first.id]);
});

test('after a partial re-run each job shows its latest attempt and the others stay on the graph', async () => {
    const lint = final.jobs.find(({ name }) => name === 'setup')!;
    const rerun = { ...lint, id: 999, run_attempt: 2, conclusion: 'failure' };
    const { read } = await github({ sha: 'partial', jobs: [...final.jobs, rerun] });
    const graph = await read();
    expect(graph.nodes[0].jobs.map(({ id, conclusion }) => [id, conclusion])).toEqual([[999, 'failure']]);
    expect(
        states(graph)
            .slice(1)
            .map(([id, , count]) => [id, count])
    ).toEqual([
        ['build', 1],
        ['test', 4],
        ['skipped', 1],
        ['call', 2],
        ['deploy', 1],
    ]);
    const requested = (fetched!.mock.calls as [string][]).map(([input]) => new URL(input)).filter((at) => at.pathname.endsWith('/runs/7/jobs'));
    expect(requested[0].searchParams.get('filter')).toBe('all');
});

test('re-running one of several same-named jobs keeps the rest on the graph', async () => {
    const setup = final.jobs.find(({ name }) => name === 'setup')!;
    const twins = [
        { ...setup, id: 500, run_attempt: 1 },
        { ...setup, id: 501, run_attempt: 1 },
        { ...setup, id: 600, run_attempt: 2 },
    ];
    const { read } = await github({ sha: 'twins', jobs: [...twins, ...final.jobs.filter(({ name }) => name !== 'setup')] });
    expect((await read()).nodes[0].jobs.map(({ id }) => id)).toEqual([500, 600]);
});
