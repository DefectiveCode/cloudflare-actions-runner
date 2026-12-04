import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directories: string[] = [];

afterEach(() => Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

type Scenario = { run?: string; step: string | null; state?: string };

async function check({ run = 'completed', step, state = 'inactive' }: Scenario) {
    const fake = await mkdtemp(join(tmpdir(), 'starved-'));
    directories.push(fake);
    const conclusion = step === 'success' ? 'success' : 'failure';
    const job = { status: run, conclusion, runner_name: 'runner-own', steps: [{ name: 'Exhaust memory', conclusion: step }] };
    const instances = [{ name: 'runner-own', state }];
    const write = async (name: string, body: string) => {
        await Bun.write(join(fake, name), `#!/usr/bin/env bash\n${body}\n`);
        await chmod(join(fake, name), 0o755);
    };
    await write(
        'gh',
        `case "$*" in
*dispatches*) echo '{"workflow_run_id":42}' ;;
*actions/runners*) echo runner-own ;;
*actions/runs/42/jobs*) echo '${JSON.stringify({ jobs: [job] })}' ;;
*actions/runs/42*) echo '${JSON.stringify({ status: run, conclusion })}' ;;
"run cancel"*) ;;
*) echo '{"default_branch":"main"}' ;;
esac`
    );
    await write(
        'bunx',
        `case "$*" in
*--search*) echo '${JSON.stringify(instances)}' ;;
*) echo x >> "${fake}/calls"; if [ "$(wc -l < "${fake}/calls")" -eq 2 ]; then echo '{"instances":[{"name":"runner-own","state":"running"}]}'; else echo '{"instances":[]}'; fi ;;
esac`
    );
    const script = Bun.spawn(
        [
            process.execPath,
            'scripts/starved-runner-check.ts',
            '--repo',
            'o/r',
            '--app',
            'app',
            '--poll-seconds',
            '0.05',
            '--cancel-after',
            '0.002',
            '--finish-within',
            '0.002',
            '--stop-within',
            '0.004',
        ],
        { env: { ...process.env, PATH: `${fake}:${process.env.PATH}` }, stdout: 'pipe', stderr: 'pipe' }
    );
    const timer = setTimeout(() => script.kill(), 6000);
    const [code, output] = await Promise.all([script.exited, new Response(script.stdout).text()]);
    clearTimeout(timer);
    return { code, output };
}

test('a job that survives its memory step is not a pass', async () => {
    const { code, output } = await check({ step: 'success' });
    expect(output).toContain('starvation was not observed');
    expect(code).toBe(1);
}, 10_000);

test('an observed starvation passes once the run’s own container has stopped, and fails while it lives', async () => {
    expect(await check({ step: 'failure' })).toMatchObject({ code: 0, output: expect.stringContaining('PASS') });
    expect(await check({ step: 'failure', state: 'running' })).toMatchObject({ code: 1, output: expect.stringContaining('still live') });
}, 15_000);

test('a run GitHub never finishes fails at the hard deadline instead of waiting on', async () => {
    expect(await check({ run: 'in_progress', step: null })).toMatchObject({ code: 1, output: expect.stringContaining('did not finish') });
}, 10_000);
