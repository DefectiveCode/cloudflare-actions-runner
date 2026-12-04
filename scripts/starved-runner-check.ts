import { sleep } from 'bun';
import { parseArgs } from 'node:util';
import { runnerLabel } from '../app/lib/cloudflare';

const { values } = parseArgs({
    options: {
        repo: { type: 'string' },
        app: { type: 'string' },
        'cancel-after': { type: 'string', default: '12' },
        'finish-within': { type: 'string', default: '5' },
        'stop-within': { type: 'string', default: '12' },
        'poll-seconds': { type: 'string', default: '15' },
    },
});
const { repo, app } = values;
if (!repo || !app) throw new Error('Usage: bun scripts/starved-runner-check.ts --repo <owner/name> --app <container application ID>');

const workflow = 'starved-runner.yml';
const starvingStep = 'Exhaust memory';
const starvingScript = 'free -m';
const exhaustion = /tail: memory exhausted|oom_kill rose from \d+ to \d+/;
const minute = 60_000;
const cancelWithinMs = 30_000;
const pollMs = Number(values['poll-seconds']) * 1000;
const stamp = () => new Date().toISOString().slice(11, 19);
const log = (message: string) => console.log(`${stamp()} ${message}`);

function fail(message: string, code = 1): never {
    log(message);
    process.exit(code);
}

const left = (until: number) => Math.max(0, until - Date.now());
const pause = (until: number) => sleep(Math.min(pollMs, left(until)));

async function poll(until: number, command: string[]) {
    const timeout = left(until);
    if (!timeout) return null;
    const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'inherit', timeout, killSignal: 'SIGKILL' });
    const output = new Response(child.stdout).text();
    const code = await child.exited;
    return child.signalCode ? null : { code, output: await output };
}

async function attempt(until: number, command: string[]) {
    return (await poll(until, command)) ?? fail(`FAIL: out of time waiting for ${command.slice(0, 3).join(' ')}`);
}

async function read(until: number, command: string[]) {
    const { code, output } = await attempt(until, command);
    if (code !== 0) fail(`FAIL: ${command.join(' ')} exited with code ${code}`);
    return output;
}

const api = async <T>(until: number, ...args: string[]) => JSON.parse(await read(until, ['gh', 'api', ...args])) as T;

type Run = { status: string; conclusion: string | null };

type Job = { id: number; conclusion: string | null; runner_name: string | null; steps: { name: string; conclusion: string | null }[] };

const cancelAt = Date.now() + Number(values['cancel-after']) * minute;
const finishWithin = Number(values['finish-within']) * minute;
let finishBy = cancelAt + finishWithin;

const { default_branch: ref } = await api<{ default_branch: string }>(finishBy, `repos/${repo}`);
const { workflow_run_id: id } = await api<{ workflow_run_id: number }>(
    finishBy,
    '-X',
    'POST',
    `repos/${repo}/actions/workflows/${workflow}/dispatches`,
    '-f',
    `ref=${ref}`,
    '-F',
    'return_run_details=true'
);
log(`Dispatched https://github.com/${repo}/actions/runs/${id}`);

const launches = new Set<string>();
const labelled = `.runners[] | select(any(.labels[].name; . == "${runnerLabel(id, 'lite')}")) | .name`;
const listRunners = ['gh', 'api', '--paginate', `repos/${repo}/actions/runners`, '--jq', labelled];
const readRun = ['gh', 'api', `repos/${repo}/actions/runs/${id}`];

function remember(listing: string) {
    const names = listing.split('\n').filter(Boolean);
    for (const name of names) launches.add(name);
    return names;
}

const record = async (until: number) => remember(await read(until, listRunners));

async function observe(until: number, command: string[]) {
    const done = await poll(until, command);
    if (done && done.code !== 0) fail(`FAIL: ${command.join(' ')} exited with code ${done.code}`);
    return done?.output;
}

let canceled = false;
let run: Run = { status: 'queued', conclusion: null };
while (run.status !== 'completed') {
    if (!canceled && Date.now() >= cancelAt) {
        await read(Date.now() + cancelWithinMs, ['gh', 'run', 'cancel', String(id), '--repo', repo]);
        canceled = true;
        finishBy = Date.now() + finishWithin;
        log('Canceled the run');
    }
    if (canceled && Date.now() >= finishBy) fail('FAIL: GitHub did not finish the run, even after canceling it');
    const until = canceled ? finishBy : cancelAt;
    const state = await observe(until, readRun);
    if (state) run = JSON.parse(state) as Run;
    if (run.status === 'completed') break;
    remember((await observe(until, listRunners)) ?? '');
    log(`Run ${run.status}, ${launches.size} launch(es) registered for it`);
    await pause(until);
}
log(`GitHub finished the run: ${run.conclusion}`);

const stopBy = Date.now() + Number(values['stop-within']) * minute;
await record(stopBy);
const {
    jobs: [job],
} = await api<{ jobs: Job[] }>(stopBy, `repos/${repo}/actions/runs/${id}/jobs`);
if (job.runner_name) launches.add(job.runner_name);
if (!launches.size) fail('INCONCLUSIVE: no runner was ever registered for this run', 2);

const step = job.steps.find(({ name }) => name === starvingStep);
const { output: jobLog } = await attempt(stopBy, ['gh', 'api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/${job.id}/logs`]);
const stepLog = jobLog.split('##[group]Run ').find((section) => section.startsWith(starvingScript)) ?? '';
if (step?.conclusion !== 'failure' || !exhaustion.test(stepLog)) {
    fail(`FAIL: memory exhaustion was not shown (job ${job.conclusion}, ${starvingStep}: ${step?.conclusion ?? 'not run'})`);
}

type Instance = { name: string; state: string };

const stopped = ['inactive', 'stopped', 'failed'];

async function cleanup() {
    const stillRegistered = await record(stopBy);
    const names = [...launches];
    const containers = await Promise.all(
        names.map(async (name) => {
            const found = await read(stopBy, ['bunx', 'wrangler', 'containers', 'instances', app!, '--json', '--search', name]);
            return (JSON.parse(found) as Instance[]).filter((instance) => instance.name === name);
        })
    );
    return {
        unseen: names.filter((_, index) => !containers[index].length),
        live: containers.flat().flatMap(({ name, state }) => (stopped.includes(state) ? [] : [name])),
        registered: names.filter((name) => stillRegistered.includes(name)),
    };
}

let remaining = await cleanup();
while ((remaining.live.length || remaining.registered.length) && left(stopBy) > pollMs * 2) {
    log(`Waiting for ${[...new Set([...remaining.live, ...remaining.registered])].join(', ')}`);
    await pause(stopBy);
    remaining = await cleanup();
}
if (remaining.live.length) fail(`FAIL: containers still live: ${remaining.live.join(', ')}`);
if (remaining.registered.length) fail(`FAIL: runners still registered on GitHub: ${remaining.registered.join(', ')}`);
if (remaining.unseen.length) fail(`INCONCLUSIVE: no container was ever listed for ${remaining.unseen.join(', ')}`, 2);
log(`PASS: memory ran out and every launch for this run has stopped and left GitHub: ${[...launches].join(', ')}`);
process.exit(0);
