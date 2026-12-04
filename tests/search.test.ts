import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { searchLimits, type SearchHit, type SearchResults } from '../app/lib/search';
import type { TestCoordinator } from './fixture';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;
let stub: TestCoordinator;

const alpha = { id: 1, name: 'acme/widgets' };
const beta = { id: 2, name: 'acme/gadgets_pro' };

type Run = {
    repo?: typeof alpha;
    id: number;
    pr?: number;
    branch: string;
    sha: string;
    title: string;
    workflow?: string;
    jobs: { id: number; name: string; conclusion?: string | null; status?: string; attempt?: number }[];
};

const hex = (start: string) => start.padEnd(40, '0');

const runs: Run[] = [
    { id: 500, pr: 12, branch: 'feat/search', sha: hex('abcd1234'), title: 'Rebuild search', jobs: [{ id: 9001, name: 'unit' }] },
    {
        id: 501,
        pr: 12,
        branch: 'feat/search',
        sha: hex('beef5678'),
        title: 'Rebuild search',
        jobs: [{ id: 9002, name: 'unit', conclusion: 'failure' }],
    },
    { id: 600, pr: 120, branch: 'feat/billing', sha: hex('1212aaaa'), title: 'Billing totals', jobs: [{ id: 9003, name: 'unit' }] },
    { id: 700, pr: 3, branch: 'fix/php-12', sha: hex('cccc1111'), title: 'Support PHP 12', jobs: [{ id: 9004, name: 'matrix' }] },
    {
        id: 1200,
        branch: 'main',
        sha: hex('dddd2222'),
        title: 'Nightly 100% coverage',
        workflow: 'Nightly',
        jobs: [{ id: 9005, name: 'coverage report' }],
    },
    { id: 800, branch: 'chore/1000-lines', sha: hex('eeee3333'), title: 'Split a big file', jobs: [{ id: 9006, name: 'lint' }] },
    { repo: beta, id: 900, pr: 7, branch: 'feat/Under_Score', sha: hex('0abcd999'), title: 'Rename', jobs: [{ id: 9007, name: 'deploy' }] },
    {
        repo: beta,
        id: 901,
        branch: 'feat/underxscore',
        sha: hex('ffff4444'),
        title: 'Queue work',
        jobs: [{ id: 9008, name: 'deploy', status: 'queued' }],
    },
    {
        repo: beta,
        id: 902,
        branch: 'main',
        sha: hex('9999abab'),
        title: 'Retried',
        jobs: [
            { id: 9009, name: 'flaky', conclusion: 'failure', attempt: 1 },
            { id: 9010, name: 'flaky', attempt: 2 },
            { id: 9011, name: 'ignored', conclusion: 'skipped', attempt: 2 },
        ],
    },
];

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    await runtime.ready;
    stub = (await coordinator(runtime, 'search')) as unknown as TestCoordinator;
    await stub.search('');
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    const query = (statement: string, ...values: (string | number | null)[]) => sql.exec(statement, ...(values as string[]));
    for (const repo of [alpha, beta]) await query('INSERT INTO repositories (repo_id, full_name) VALUES (?, ?)', repo.id, repo.name);
    for (const { repo = alpha, id, pr, branch, sha, title, workflow = 'CI', jobs } of runs) {
        for (const attempt of new Set(jobs.map((job) => job.attempt ?? 1))) {
            await query(
                'INSERT INTO runs (repo_id, run_id, attempt, head_branch, head_sha, title, pr_number) VALUES (?, ?, ?, ?, ?, ?, ?)',
                repo.id,
                id,
                attempt,
                branch,
                sha,
                title,
                pr ?? null
            );
        }
        for (const { id: jobId, name, status = 'completed', conclusion = 'success', attempt = 1 } of jobs) {
            await query(
                `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, label, status, conclusion, queued_at, workflow_name, head_branch, head_sha)
                VALUES (?, ?, ?, ?, ?, 'label', ?, ?, ?, ?, ?, ?)`,
                repo.id,
                jobId,
                attempt,
                id,
                name,
                status,
                status === 'completed' ? conclusion : null,
                1_700_000_000_000 + jobId * 1000,
                workflow,
                branch,
                sha
            );
        }
    }
}, 60_000);

afterAll(() => runtime.dispose());

async function seed(
    id: number,
    values: { name?: string; attempt?: number; branch?: string; title?: string; pr?: number; run?: number; at?: number }
) {
    const { name = 'build', attempt = 1, branch = 'extra', title = 'Extra', pr, run = id, at = id } = values;
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    await sql.exec(
        'INSERT OR IGNORE INTO runs (repo_id, run_id, attempt, head_branch, head_sha, title, pr_number) VALUES (1, ?, ?, ?, ?, ?, ?)',
        run,
        attempt,
        branch,
        'f00d',
        title,
        pr ?? (null as never)
    );
    await sql.exec(
        `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, status, conclusion, queued_at, workflow_name, head_branch, head_sha)
        VALUES (1, ?, ?, ?, ?, 'completed', 'success', ?, 'CI', ?, 'f00d')`,
        id,
        attempt,
        run,
        name,
        at,
        branch
    );
}

async function unseed() {
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    await sql.exec('DELETE FROM jobs WHERE job_id >= 3000 AND job_id < 4000');
    await sql.exec('DELETE FROM runs WHERE run_id >= 3000 AND run_id < 4000');
}

const search = async (term: string) => (await stub.search(term)) as unknown as SearchResults;
const runIds = (hits: SearchHit[]) => hits.map(({ runId }) => runId);
const jobIds = (hits: SearchHit[]) => hits.map(({ jobId }) => jobId);
const branches = (hits: SearchHit[]) => hits.map(({ branch }) => branch);

test('a pull request number finds that pull request first, with its latest run, then longer numbers', async () => {
    for (const term of ['12', '#12']) {
        const { pullRequests } = await search(term);
        expect(pullRequests.slice(0, 2).map(({ prNumber, runId }) => [prNumber, runId])).toEqual([
            [12, 501],
            [120, 600],
        ]);
        expect(pullRequests[0].result).toBe('Failed');
    }
    expect((await search('12')).pullRequests.map(({ prNumber }) => prNumber)).toEqual([12, 120, 3]);
    expect((await search('#12')).pullRequests.map(({ prNumber }) => prNumber)).toEqual([12, 120]);
});

test('a bare number also finds run and job IDs, and a hash keeps it to pull requests', async () => {
    expect(runIds((await search('1200')).runs)).toEqual([1200]);
    expect((await search('12')).runs.map(({ runId }) => runId)).toEqual([501, 500, 1200, 600, 700]);
    expect(runIds((await search('#12')).runs)).toEqual([501, 500, 600]);
    expect(jobIds((await search('9004')).jobs)).toEqual([9004]);
    expect(runIds((await search('600')).runs)[0]).toBe(600);
});

test('a commit is found by its full SHA or a prefix of four or more characters, never from the middle', async () => {
    for (const term of [hex('abcd1234'), 'ABCD1234', 'abcd']) {
        const found = await search(term);
        expect([term, found.pullRequests[0].runId, runIds(found.runs)[0], jobIds(found.jobs)[0]]).toEqual([term, 500, 500, 9001]);
    }
    expect(runIds((await search('abcd')).runs)).toEqual([500]);
    expect(runIds((await search('abc')).runs)).toEqual([]);
    expect(runIds((await search('bcd1')).runs)).toEqual([]);
});

test('branch, repository, workflow, job and title match without case, exact before prefix before contains', async () => {
    expect(branches((await search('FEAT/SEARCH')).branches)).toEqual(['feat/search']);
    expect((await search('feat/search')).branches[0].runId).toBe(501);
    expect((await search('gadgets')).branches.every(({ repository }) => repository === beta.name)).toBe(true);
    expect(runIds((await search('nightly')).runs)).toEqual([1200]);
    expect(jobIds((await search('coverage report')).jobs)).toEqual([9005]);
    expect((await search('billing totals')).pullRequests.map(({ prNumber }) => prNumber)).toEqual([120]);
    expect(branches((await search('main')).branches)).toEqual(['main', 'main']);
    expect(jobIds((await search('rebuild unit')).jobs)).toEqual([]);
    expect(jobIds((await search('search unit')).jobs)).toEqual([9002, 9001]);
});

test('an exact match outranks a newer prefix match, which outranks a newer partial one', async () => {
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    for (const [id, branch] of [
        [2001, 'rank'],
        [2002, 'rank/prefix'],
        [2003, 'has/rank'],
    ] as const) {
        await sql.exec(
            `INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, status, conclusion, queued_at, head_branch, head_sha)
            VALUES (1, ?, 1, ?, 'build', 'completed', 'success', ?, ?, 'f00d')`,
            id,
            id,
            id,
            branch
        );
    }
    expect(branches((await search('rank')).branches)).toEqual(['rank', 'rank/prefix', 'has/rank']);
    await sql.exec('DELETE FROM jobs WHERE job_id IN (2001, 2002, 2003)');
});

test('wildcard and quote characters are plain text', async () => {
    expect(runIds((await search('%')).runs)).toEqual([1200]);
    expect(branches((await search('under_score')).branches)).toEqual(['feat/Under_Score']);
    for (const term of ["' OR 1=1 --", '\\', '"']) {
        expect(Object.values(await search(term)).flat()).toEqual([]);
    }
    expect((await search('feat')).branches.length).toBeGreaterThan(0);
});

test('queued jobs are found, only the latest attempt shows, skipped jobs never do, and groups are capped', async () => {
    expect((await search('queue work')).runs).toMatchObject([{ runId: 901, result: 'Running' }]);
    expect((await search('9008')).jobs).toMatchObject([{ jobId: 9008, result: 'Queued' }]);
    expect((await search('flaky')).jobs).toMatchObject([{ jobId: 9010, result: 'Succeeded' }]);
    expect((await search('ignored')).jobs).toEqual([]);
    expect((await search('9002')).jobs).toMatchObject([{ jobId: 9002, result: 'Job failed' }]);
    const recent = await search('');
    expect([recent.pullRequests.length, recent.runs.length, recent.jobs.length, recent.branches.length]).toEqual([
        4,
        searchLimits.runs,
        searchLimits.jobs,
        searchLimits.branches,
    ]);
});

test('a group opens the member that matched, preferring the better match over a newer one', async () => {
    await seed(3001, { run: 3001, pr: 77, title: 'zebra', branch: 'topic' });
    await seed(3002, { run: 3002, pr: 77, title: 'zebra crossing', branch: 'topic' });
    await seed(3003, { run: 3003, pr: 77, title: 'unrelated', branch: 'topic' });
    expect((await search('zebra')).pullRequests.map(({ runId }) => runId)).toEqual([3001]);
    expect((await search('crossing')).pullRequests.map(({ runId }) => runId)).toEqual([3002]);
    expect((await search('topic')).pullRequests.map(({ runId }) => runId)).toEqual([3003]);
    await unseed();
});

test('an exact pull request number outranks a newer branch with that exact name', async () => {
    await seed(3010, { pr: 88, branch: '12', at: 1_900_000_000_000 });
    expect((await search('12')).pullRequests.map(({ prNumber }) => prNumber).slice(0, 2)).toEqual([12, 88]);
    expect(runIds((await search('12')).runs).slice(0, 3)).toEqual([501, 500, 3010]);
    await unseed();
});

test('a job that a partial rerun did not repeat stays findable, and a repeated one shows its latest attempt', async () => {
    await seed(3020, { run: 3020, name: 'compile', attempt: 1 });
    await seed(3021, { run: 3020, name: 'integration', attempt: 1 });
    await seed(3022, { run: 3020, name: 'integration', attempt: 2 });
    expect((await search('compile')).jobs).toMatchObject([{ jobId: 3020, result: 'Succeeded' }]);
    expect(jobIds((await search('integration')).jobs)).toEqual([3022]);
    expect((await search('3020')).runs).toMatchObject([{ runId: 3020, result: 'Succeeded' }]);
    await unseed();
});

test('case is ignored for accented and other non-ASCII letters', async () => {
    await seed(3030, { name: 'Éclair ÅNGSTRÖM', branch: 'ΔΟΚΙΜΗ', title: 'Über schnell' });
    for (const term of ['éclair', 'ÉCLAIR', 'ångström', 'Ångström']) expect([term, jobIds((await search(term)).jobs)]).toEqual([term, [3030]]);
    expect(branches((await search('δοκιμη')).branches)).toEqual(['ΔΟΚΙΜΗ']);
    expect(runIds((await search('über')).runs)).toEqual([3030]);
    await unseed();
});

test('a query of many different non-ASCII letters matches a whole alphabet and never overflows the statement', async () => {
    const alphabet = 'абвгдежзийклмнопрстуфхцчшщъыьэюя αβγδεζηθικλμνξοπρστυφχψω';
    await seed(3040, { name: alphabet.toUpperCase() });
    expect(jobIds((await search(alphabet)).jobs)).toEqual([3040]);
    const beyond = Array.from({ length: 100 }, (_, index) => String.fromCodePoint(0x101 + index * 2)).join('');
    expect(jobIds((await search(beyond)).jobs)).toEqual([]);
    await unseed();
});

test('jobs that share a name in one attempt are all found', async () => {
    await seed(3050, { run: 3050, name: 'shard' });
    await seed(3051, { run: 3050, name: 'shard' });
    expect(jobIds((await search('shard')).jobs)).toEqual([3051, 3050]);
    await unseed();
});
