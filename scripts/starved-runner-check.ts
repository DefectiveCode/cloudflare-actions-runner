import { $, sleep } from 'bun';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
    options: {
        repo: { type: 'string' },
        app: { type: 'string' },
        'cancel-after': { type: 'string', default: '12' },
        'stop-within': { type: 'string', default: '12' },
    },
});
const { repo, app } = values;
if (!repo || !app) throw new Error('Usage: bun scripts/starved-runner-check.ts --repo <owner/name> --app <container application ID>');

const workflow = 'starved-runner.yml';
const minute = 60_000;
const pollMs = 15_000;
const stamp = () => new Date().toISOString().slice(11, 19);
const log = (message: string) => console.log(`${stamp()} ${message}`);

type Instance = { name: string | null; state: string };

type Job = { status: string; conclusion: string | null; runner_name: string | null };

async function liveContainers() {
    const { instances } = (await $`bunx wrangler containers instances ${app} --json --per-page 100`.json()) as { instances: Instance[] };
    return instances.filter(({ state }) => state !== 'inactive' && state !== 'stopped' && state !== 'failed').map(({ name }) => name!);
}

const before = await liveContainers();
if (before.length) throw new Error(`Run this on an idle installation. Containers already live: ${before.join(', ')}`);

const { default_branch: ref } = (await $`gh api repos/${repo}`.json()) as { default_branch: string };
const { workflow_run_id: run } =
    (await $`gh api -X POST repos/${repo}/actions/workflows/${workflow}/dispatches -f ref=${ref} -F return_run_details=true`.json()) as {
        workflow_run_id: number;
    };
log(`Dispatched https://github.com/${repo}/actions/runs/${run}`);

const seen = new Set<string>();

async function observe() {
    const live = await liveContainers();
    for (const name of live) seen.add(name);
    return live;
}

async function readJob() {
    const { jobs } = (await $`gh api repos/${repo}/actions/runs/${run}/jobs`.json()) as { jobs: Job[] };
    return jobs[0];
}

const cancelAt = Date.now() + Number(values['cancel-after']) * minute;
let canceled = false;
let job = await readJob();
while (job?.status !== 'completed') {
    const live = await observe();
    log(`Job ${job?.status ?? 'not listed'}, runner ${job?.runner_name ?? 'none'}, ${live.length} live container(s)`);
    if (!canceled && Date.now() > cancelAt) {
        await $`gh run cancel ${run} --repo ${repo}`;
        canceled = true;
        log('Canceled the run');
    }
    await sleep(pollMs);
    job = await readJob();
}
log(`GitHub finished the job: ${job.conclusion}`);

const stopBy = Date.now() + Number(values['stop-within']) * minute;
let live = await observe();
while (live.length && Date.now() < stopBy) {
    log(`Waiting for ${live.join(', ')}`);
    await sleep(pollMs);
    live = await observe();
}

if (!seen.size) {
    log('INCONCLUSIVE: no container was ever listed for this run');
    process.exit(2);
}
if (live.length) {
    log(`FAIL: still live ${values['stop-within']} minutes after the job finished: ${live.join(', ')}`);
    process.exit(1);
}
log(`PASS: every container this run started has stopped: ${[...seen].join(', ')}`);
