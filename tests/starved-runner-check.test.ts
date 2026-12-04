import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerLabel } from '../app/lib/cloudflare';
import { script } from './shell';

const directories: string[] = [];

afterEach(() => Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

type Scenario = { run?: string; step?: string; logs?: string; instances?: object[]; registered?: boolean; gh?: string };

const killed = 'tail: memory exhausted\nexhaust-memory-exit=137';

async function check({
    run = 'completed',
    step = 'failure',
    logs = killed,
    instances = [{ name: 'runner-own', state: 'inactive' }],
    registered = false,
    gh,
}: Scenario = {}) {
    const fake = await mkdtemp(join(tmpdir(), 'starved-'));
    directories.push(fake);
    const conclusion = step === 'success' ? 'success' : 'failure';
    const job = { id: 7, status: run, conclusion, runner_name: 'runner-own', steps: [{ name: 'Exhaust memory', conclusion: step }] };
    await script(
        join(fake, 'gh'),
        gh ??
            `case "$*" in
*dispatches*) echo '{"workflow_run_id":42}' ;;
*actions/runners*"${runnerLabel(42, 'lite')}"*) echo x >> "${fake}/listed"; if ${registered} || [ "$(wc -l < "${fake}/listed")" -le 1 ]; then echo runner-own; fi ;;
*actions/jobs/7/logs*) printf '%s\\n' '${logs}' ;;
*actions/runs/42/jobs*) echo '${JSON.stringify({ jobs: [job] })}' ;;
*actions/runs/42*) echo '${JSON.stringify({ status: run, conclusion })}' ;;
"run cancel"*) ;;
*) echo '{"default_branch":"main"}' ;;
esac`
    );
    await script(join(fake, 'bunx'), `echo '${JSON.stringify(instances)}'`);
    const flags = { 'poll-seconds': '0.05', 'cancel-after': '0.01', 'finish-within': '0.01', 'stop-within': '0.01' };
    const started = Date.now();
    const child = Bun.spawn(
        [
            process.execPath,
            'scripts/starved-runner-check.ts',
            '--repo',
            'o/r',
            '--app',
            'app',
            ...Object.entries(flags).flatMap(([k, v]) => [`--${k}`, v]),
        ],
        { env: { ...process.env, PATH: `${fake}:${process.env.PATH}` }, stdout: 'pipe', stderr: 'pipe' }
    );
    const timer = setTimeout(() => child.kill(), 6000);
    const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    clearTimeout(timer);
    return { code, output, seconds: (Date.now() - started) / 1000 };
}

const outcome = (code: number, text: string) => ({ code, output: expect.stringContaining(text) });

test('a failed memory step passes only with evidence in the log that memory ran out', async () => {
    expect(await check({ step: 'success' })).toMatchObject(outcome(1, 'exhaustion was not shown'));
    expect(await check({ logs: 'exhaust-memory-exit=1\nsomething else broke' })).toMatchObject(outcome(1, 'exhaustion was not shown'));
    expect(await check()).toMatchObject(outcome(0, 'PASS'));
}, 20_000);

test('every launch recorded for the run must have had a container, stopped it and left GitHub', async () => {
    expect(await check({ instances: [] })).toMatchObject(outcome(2, 'INCONCLUSIVE'));
    expect(await check({ instances: [{ name: 'runner-own', state: 'running' }] })).toMatchObject(outcome(1, 'still live'));
    expect(await check({ registered: true })).toMatchObject(outcome(1, 'still registered'));
}, 20_000);

test('an unfinished run and a hung command both end at the deadline', async () => {
    expect(await check({ run: 'in_progress' })).toMatchObject(outcome(1, 'did not finish'));
    const hung = await check({ gh: 'sleep 30' });
    expect(hung).toMatchObject(outcome(1, 'out of time'));
    expect(hung.seconds).toBeLessThan(5);
}, 20_000);
