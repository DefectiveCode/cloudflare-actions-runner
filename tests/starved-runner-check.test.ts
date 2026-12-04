import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerLabel } from '../app/lib/cloudflare';
import { script } from './shell';

const directories: string[] = [];

afterEach(() => Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

type Scenario = {
    run?: string;
    step?: string;
    logs?: string;
    instances?: object[];
    registered?: boolean;
    late?: boolean;
    hungPolls?: boolean;
    finishWithin?: string;
    gh?: string;
};

const jobLog = (starving: string, later = '') => `##[group]Run free -m\n##[endgroup]\n${starving}\n##[group]Run echo after\n##[endgroup]\n${later}`;

const killed = jobLog('Killed\noom_kill rose from 0 to 1\nexhaust-memory-exit=137');

async function check({
    run = 'completed',
    step = 'failure',
    logs = killed,
    instances = [{ name: 'runner-own', state: 'inactive' }],
    registered = false,
    late = false,
    hungPolls = false,
    finishWithin = '0.025',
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
*actions/runners*"${runnerLabel(42, 'lite')}"*) echo x >> "${fake}/listed"; if ${registered} || [ "$(wc -l < "${fake}/listed")" -le 1 ]; then echo runner-own; elif ${late}; then echo runner-late; fi ;;
*actions/jobs/7/logs*) printf '%s\\n' '${logs}' ;;
*actions/runs/42/jobs*) echo '${JSON.stringify({ jobs: [job] })}' ;;
*actions/runs/42*) if ${hungPolls}; then exec sleep 30; fi; echo '${JSON.stringify({ status: run, conclusion })}' ;;
"run cancel"*) echo x >> "${fake}/canceled" ;;
*) echo '{"default_branch":"main"}' ;;
esac`
    );
    await script(join(fake, 'bunx'), `echo '${JSON.stringify(instances)}'`);
    const flags = { 'poll-seconds': '0.05', 'cancel-after': '0.025', 'finish-within': finishWithin, 'stop-within': '0.03' };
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
    return { code, output, seconds: (Date.now() - started) / 1000, canceled: await Bun.file(join(fake, 'canceled')).exists() };
}

const outcome = (code: number, text: string) => ({ code, output: expect.stringContaining(text) });

test('a failed memory step passes only when its own log shows the kernel or the program ran out of memory', async () => {
    expect(await check({ step: 'success' })).toMatchObject(outcome(1, 'exhaustion was not shown'));
    expect(await check({ logs: jobLog('Killed\nexhaust-memory-exit=137\nProcess completed with exit code 137.') })).toMatchObject(
        outcome(1, 'exhaustion was not shown')
    );
    expect(await check({ logs: jobLog('Killed', 'tail: memory exhausted') })).toMatchObject(outcome(1, 'exhaustion was not shown'));
    expect(await check({ logs: jobLog('tail: memory exhausted') })).toMatchObject(outcome(0, 'PASS'));
    expect(await check()).toMatchObject(outcome(0, 'PASS'));
}, 30_000);

test('every launch recorded for the run, even one first seen during cleanup, must stop and leave GitHub', async () => {
    expect(await check({ instances: [] })).toMatchObject(outcome(2, 'INCONCLUSIVE'));
    expect(await check({ instances: [{ name: 'runner-own', state: 'running' }] })).toMatchObject(outcome(1, 'still live'));
    expect(await check({ registered: true })).toMatchObject(outcome(1, 'still registered'));
    expect(await check({ late: true })).toMatchObject(outcome(1, 'still registered on GitHub: runner-late'));
}, 30_000);

test('an unfinished run is canceled and then fails at its deadline, and a hung command is cut off', async () => {
    expect(await check({ run: 'in_progress' })).toMatchObject({ ...outcome(1, 'did not finish'), canceled: true });
    expect(await check({ run: 'in_progress', finishWithin: '0' })).toMatchObject({ ...outcome(1, 'did not finish'), canceled: true });
    const hung = await check({ gh: 'sleep 30' });
    expect(hung).toMatchObject(outcome(1, 'out of time'));
    expect(hung.seconds).toBeLessThan(5);
}, 30_000);

async function starvingStep(killedByKernel: boolean) {
    const fake = await mkdtemp(join(tmpdir(), 'starving-step-'));
    directories.push(fake);
    const events = join(fake, 'memory.events');
    await Bun.write(events, 'oom 3\noom_kill 3\n');
    await script(join(fake, 'free'), 'true');
    await script(join(fake, 'sudo'), 'echo "[ 1.0] Out of memory: Killed process 1 (earlier)"');
    await script(join(fake, 'tail'), `${killedByKernel ? `printf 'oom 4\\noom_kill 4\\n' > "${events}"` : 'true'}\nexit 137`);
    const workflow = Bun.YAML.parse(await Bun.file('scripts/starved-runner.yml').text()) as { jobs: { starved: { steps: { run: string }[] } } };
    const body = workflow.jobs.starved.steps[0].run.replaceAll('/sys/fs/cgroup/memory.events', events);
    const child = Bun.spawn(['bash', '-e', '-c', body], { env: { ...process.env, PATH: `${fake}:${process.env.PATH}` }, stdout: 'pipe' });
    return { output: await new Response(child.stdout).text(), code: await child.exited };
}

test('a status poll that hangs before the cancel time cannot take the cancellation’s turn', async () => {
    expect(await check({ run: 'in_progress', hungPolls: true })).toMatchObject({ ...outcome(1, 'did not finish'), canceled: true });
}, 15_000);

test('the starving step reports a kernel kill only when the kill counter rose while it ran', async () => {
    const killed = await starvingStep(true);
    expect(killed).toMatchObject({ code: 137, output: expect.stringContaining('oom_kill rose from 3 to 4') });
    const otherwise = await starvingStep(false);
    expect(otherwise.code).toBe(137);
    expect(otherwise.output).not.toMatch(/oom_kill rose|Out of memory/);
});
