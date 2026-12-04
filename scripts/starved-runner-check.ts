import { $, sleep } from 'bun';
import { parseArgs } from 'node:util';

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
const minute = 60_000;
const pollMs = Number(values['poll-seconds']) * 1000;
const stamp = () => new Date().toISOString().slice(11, 19);
const log = (message: string) => console.log(`${stamp()} ${message}`);

function fail(message: string, code = 1): never {
    log(message);
    process.exit(code);
}

type Run = { status: string; conclusion: string | null };

type Job = { conclusion: string | null; runner_name: string | null; steps: { name: string; conclusion: string | null }[] };

const { default_branch: ref } = (await $`gh api repos/${repo}`.json()) as { default_branch: string };
const { workflow_run_id: id } =
    (await $`gh api -X POST repos/${repo}/actions/workflows/${workflow}/dispatches -f ref=${ref} -F return_run_details=true`.json()) as {
        workflow_run_id: number;
    };
log(`Dispatched https://github.com/${repo}/actions/runs/${id}`);

const runners = new Set<string>();
const labelled = `.runners[] | select(any(.labels[].name; startswith("cloudflare=${id}/"))) | .name`;

async function trackRunners() {
    const registered = await $`gh api --paginate repos/${repo}/actions/runners --jq ${labelled}`.text();
    for (const name of registered.split('\n').filter(Boolean)) runners.add(name);
}

const readRun = async () => (await $`gh api repos/${repo}/actions/runs/${id}`.json()) as Run;

const cancelAt = Date.now() + Number(values['cancel-after']) * minute;
const giveUpAt = cancelAt + Number(values['finish-within']) * minute;
let canceled = false;
let run = await readRun();
while (run.status !== 'completed') {
    if (Date.now() > giveUpAt) fail(`FAIL: GitHub did not finish the run, even after canceling it`);
    await trackRunners();
    log(`Run ${run.status}, ${runners.size} runner(s) registered for it`);
    if (!canceled && Date.now() > cancelAt) {
        await $`gh run cancel ${id} --repo ${repo}`.quiet();
        canceled = true;
        log('Canceled the run');
    }
    await sleep(pollMs);
    run = await readRun();
}
log(`GitHub finished the run: ${run.conclusion}`);

await trackRunners();
const {
    jobs: [job],
} = (await $`gh api repos/${repo}/actions/runs/${id}/jobs`.json()) as { jobs: Job[] };
if (job.runner_name) runners.add(job.runner_name);
if (!runners.size) fail('INCONCLUSIVE: no runner was ever registered for this run', 2);

const step = job.steps.find(({ name }) => name === starvingStep);
const starved = job.conclusion !== 'success' && (!job.runner_name || (step !== undefined && !['success', 'skipped'].includes(step.conclusion!)));
if (!starved) fail(`FAIL: starvation was not observed (job ${job.conclusion}, ${starvingStep}: ${step?.conclusion ?? 'not run'})`);

type Instance = { name: string; state: string };

const stopped = ['inactive', 'stopped', 'failed'];

async function stillLive() {
    const found = await Promise.all(
        [...runners].map(async (name) => (await $`bunx wrangler containers instances ${app} --json --search ${name}`.json()) as Instance[])
    );
    return found.flat().filter(({ state }) => !stopped.includes(state));
}

const stopBy = Date.now() + Number(values['stop-within']) * minute;
let live = await stillLive();
while (live.length && Date.now() < stopBy) {
    log(`Waiting for ${live.map(({ name }) => name).join(', ')}`);
    await sleep(pollMs);
    live = await stillLive();
}
if (live.length) fail(`FAIL: still live ${values['stop-within']} minutes after the run finished: ${live.map(({ name }) => name).join(', ')}`);
log(`PASS: starvation was observed and every container for this run has stopped: ${[...runners].join(', ')}`);
