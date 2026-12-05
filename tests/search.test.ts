import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { searchLimits, searchTerms, type SearchHit, type SearchResults } from '../app/lib/search';
import { searchSql } from '../app/server/queries';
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

const indexed = async (term: string, object = 'search') =>
    (await (await storage(runtime, 'TestCoordinator', object)).exec('SELECT rowid FROM job_search WHERE job_search MATCH ?', `"${term}"`)).length;

test('any three characters of a branch, title, name or actor are found through the index', async () => {
    await seed(3100, { name: 'integration suite', branch: 'feature/login-page', title: 'Sign in screen', pr: 4321 });
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    await sql.exec("UPDATE runs SET actor = 'hubot-deployer' WHERE run_id = 3100");
    for (const term of ['login', 'ogin-pa', 'n scre', 'deployer', '4321', '#432']) {
        expect([term, runIds((await search(term)).runs)]).toEqual([term, [3100]]);
    }
    expect(jobIds((await search('login gratio')).jobs)).toEqual([3100]);
    expect(branches((await search('login')).branches)).toEqual(['feature/login-page']);
    expect(branches((await search('deployer')).branches)).toEqual([]);
    await unseed();
});

test('a better match tier ranks first, and within a tier the newest does, however close its text', async () => {
    await seed(3110, { name: 'quokka', branch: 'b1' });
    await seed(3111, { name: 'a quokka', branch: 'b2' });
    await seed(3112, { name: 'run the very long quokka compatibility matrix across every supported platform', branch: 'b3' });
    expect(jobIds((await search('quokka')).jobs)).toEqual([3110, 3112, 3111]);
    await unseed();
});

test('the index follows inserts, updates and deletes', async () => {
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    await seed(3120, { name: 'wombat', branch: 'marsupial', title: 'Burrow' });
    expect([await indexed('wombat'), await indexed('burrow'), (await indexed('acme/widgets')) > 0]).toEqual([1, 1, true]);

    await sql.exec("UPDATE runs SET title = 'Tunnel', pr_number = 9876 WHERE run_id = 3120");
    expect([await indexed('burrow'), await indexed('tunnel'), await indexed('#9876')]).toEqual([0, 1, 1]);
    await sql.exec("UPDATE jobs SET name = 'numbat' WHERE job_id = 3120");
    expect([await indexed('wombat'), await indexed('numbat')]).toEqual([0, 1]);
    await sql.exec("UPDATE repositories SET full_name = 'acme/renamed' WHERE repo_id = 1");
    expect([await indexed('acme/widgets'), (await indexed('acme/renamed')) > 0]).toEqual([0, true]);
    await sql.exec("UPDATE repositories SET full_name = 'acme/widgets' WHERE repo_id = 1");

    await sql.exec('DELETE FROM runs WHERE run_id = 3120');
    expect([await indexed('tunnel'), await indexed('numbat'), await indexed('marsupial')]).toEqual([0, 1, 1]);
    await sql.exec('DELETE FROM jobs WHERE job_id = 3120');
    expect([await indexed('numbat'), await indexed('marsupial')]).toEqual([0, 0]);
    await unseed();
});

test('a long enough term reads candidates from the full-text index, and a short one still works without it', async () => {
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    const plan = async (query: string) => {
        const { statement, values } = searchSql(searchTerms(query), '[]');
        return (await sql.exec(`EXPLAIN QUERY PLAN ${statement}`, ...(values as never[]))).map((row) => String(row.detail));
    };
    const long = await plan('login');
    expect(long.some((step) => /job_search VIRTUAL TABLE INDEX \d+:M/.test(step))).toBe(true);
    expect(long.filter((step) => /^SCAN jobs\b/.test(step))).toEqual([]);
    expect((await plan('ci')).some((step) => step.includes('job_search'))).toBe(false);
    expect(runIds((await search('12')).runs).length).toBeGreaterThan(0);
});

test('uninstall empties the index', async () => {
    const other = (await coordinator(runtime, 'gone')) as unknown as TestCoordinator;
    await other.search('');
    const sql = await storage(runtime, 'TestCoordinator', 'gone');
    await sql.exec("INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, status) VALUES (1, 1, 1, 1, 'platypus', 'completed')");
    expect(await indexed('platypus', 'gone')).toBe(1);
    await other.uninstall();
    expect(await indexed('platypus', 'gone')).toBe(0);
});

test('deleting a repository removes its jobs from the index', async () => {
    const sql = await storage(runtime, 'TestCoordinator', 'search');
    await sql.exec("INSERT INTO repositories (repo_id, full_name) VALUES (99, 'acme/narwhal')");
    await sql.exec("INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, status) VALUES (99, 9901, 1, 9901, 'tusk polish', 'completed')");
    expect([await indexed('narwhal'), await indexed('tusk polish')]).toEqual([1, 1]);
    await sql.exec('DELETE FROM repositories WHERE repo_id = 99');
    expect([await indexed('narwhal'), await indexed('tusk polish'), (await indexed('acme/widgets')) > 0]).toEqual([0, 0, true]);
    await sql.exec('DELETE FROM jobs WHERE repo_id = 99');
});

test('a hash number ranks that exact pull request ahead of a newer longer one', async () => {
    await seed(3200, { pr: 432, title: 'Older', branch: 'a' });
    await seed(3201, { pr: 4321, title: 'Newer', branch: 'b' });
    const { pullRequests, runs } = await search('#432');
    expect(pullRequests.map(({ prNumber }) => prNumber)).toEqual([432, 4321]);
    expect(runIds(runs)).toEqual([3200, 3201]);
    await unseed();
});

test('full-text query syntax in what a person types is plain text, never an error', async () => {
    await seed(3210, { name: 'deploy (canary) "blue" a* -x NEAR(a b) name:web', branch: 'syntax' });
    for (const term of ['"blue"', '(canary)', 'NEAR(a', 'name:web', 'a* -x', 'blue" a*']) {
        expect([term, jobIds((await search(term)).jobs)]).toEqual([term, [3210]]);
    }
    for (const term of [
        '"',
        '""',
        '"""',
        '*',
        'can*',
        '-canary',
        'NEAR',
        'NOT deploy',
        'deploy OR zzz',
        'title:deploy',
        '^deploy',
        '{name}:x',
        '((',
        'a + b',
    ]) {
        const found = await search(term);
        expect([
            term,
            Object.values(found)
                .flat()
                .every(({ runId }) => runId !== undefined),
        ]).toEqual([term, true]);
    }
    for (const term of ['can*', '-canary', 'NOT deploy', 'deploy OR zzz', 'title:deploy']) {
        expect([term, jobIds((await search(term)).jobs)]).toEqual([term, []]);
    }
    await unseed();
});
