import type { components } from '@octokit/openapi-webhooks-types';
import { DurableObject } from 'cloudflare:workers';

interface Env {
    RUNNER_PROOF: DurableObjectNamespace<RunnerProof>;
    WEBHOOK_SECRET?: string;
    STATUS_TOKEN?: string;
    EXPECTED_JOB_ID?: string;
    JIT_CONFIG?: string;
}

interface Launch {
    jobId: string;
    startedAt: number;
}

const lifetimeMs = 10 * 60 * 1000;
const instanceName = 'proof';
const encoder = new TextEncoder();

export class RunnerProof extends DurableObject<Env> {
    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        ctx.waitUntil(this.observeExit(container));
        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(lifetimeMs));
    }

    async start(jobId: string) {
        if (!this.env.JIT_CONFIG || this.env.EXPECTED_JOB_ID !== jobId) return;

        const startedAt = Date.now();
        const deadline = startedAt + lifetimeMs;
        const storage = this.ctx.storage;
        const claimed = await storage.transaction(async (txn) => {
            if (await txn.get('launch')) return false;
            await txn.put('launch', { jobId, startedAt } satisfies Launch);
            await txn.setAlarm(deadline);
            return true;
        });
        if (!claimed) return;
        await storage.sync();
        if (Date.now() >= deadline) return;

        const container = this.ctx.container!;
        try {
            container.start({ env: { ACTIONS_RUNNER_INPUT_JITCONFIG: this.env.JIT_CONFIG }, enableInternet: true });
        } catch {
            storage.kv.put('lifecycle', 'start-error');
            await storage.sync();
            throw new Error('Runner container start rejected');
        }
        storage.kv.put('lifecycle', 'start-accepted');
        this.ctx.waitUntil(this.observeExit(container));
        await container.setInactivityTimeout(lifetimeMs);
    }

    protected async observeExit(container: Container) {
        const outcome = await container.monitor().then(
            () => 'exit-observed',
            () => 'monitor-error'
        );
        const kv = this.ctx.storage.kv;
        const lifecycle = kv.get<string>('lifecycle');
        if (lifecycle !== 'alarm-stopping' && lifecycle !== 'alarm-destroyed') kv.put('lifecycle', outcome);
    }

    async status() {
        const info = await this.ctx.container!.inspect();
        const kv = this.ctx.storage.kv;
        const launch = kv.get<Launch>('launch');
        const expected = this.env.EXPECTED_JOB_ID;
        return {
            stagedJobId: this.env.JIT_CONFIG && expected && /^[1-9]\d{0,19}$/.test(expected) ? expected : null,
            jobId: launch?.jobId ?? null,
            startedAt: launch?.startedAt ?? null,
            state: info === null ? 'stopped' : 'running',
            lifecycle: kv.get<string>('lifecycle') ?? (launch ? 'claimed' : null),
        };
    }

    async alarm() {
        const container = this.ctx.container!;
        const storage = this.ctx.storage;
        if (!container.running && storage.kv.get('lifecycle') !== 'alarm-stopping') return;
        storage.kv.put('lifecycle', 'alarm-stopping');
        await storage.sync();
        await container.destroy();
        storage.kv.put('lifecycle', 'alarm-destroyed');
    }
}

async function signedByGitHub(body: ArrayBuffer, signature: string | null, secret?: string) {
    if (!secret || !signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('HMAC', key, Uint8Array.fromHex(signature.slice(7)), body);
}

async function status(request: Request, env: Env) {
    const expected = encoder.encode(`Bearer ${env.STATUS_TOKEN}`);
    const actual = encoder.encode(request.headers.get('Authorization') ?? '');
    if (!env.STATUS_TOKEN || actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected))
        return new Response(null, { status: 401 });

    return Response.json(await env.RUNNER_PROOF.getByName(instanceName).status(), { headers: { 'Cache-Control': 'no-store' } });
}

function isProofJob(event: components['schemas']['webhook-workflow-job-queued']) {
    const job = event?.workflow_job;

    return (
        event?.action === 'queued' &&
        event.repository?.full_name === 'DefectiveCode/cloudflare-actions-runner' &&
        event.repository.private === true &&
        job?.status === 'queued' &&
        job.head_branch === 'feat/runner-live-proof' &&
        job.name === 'Cloudflare runner proof' &&
        Number.isSafeInteger(job.id) &&
        Number.isSafeInteger(job.run_id) &&
        Array.isArray(job.labels) &&
        job.labels.length === 1 &&
        job.labels[0] === `cloudflare=${job.run_id}/runner=2cpu-linux-x64`
    );
}

async function webhook(request: Request, env: Env) {
    const body = await request.arrayBuffer();
    if (!(await signedByGitHub(body, request.headers.get('X-Hub-Signature-256'), env.WEBHOOK_SECRET))) return new Response(null, { status: 401 });

    const delivered = new Response(null, { status: 204 });
    if (request.headers.get('X-GitHub-Event') !== 'workflow_job') return delivered;

    const event: components['schemas']['webhook-workflow-job-queued'] = JSON.parse(new TextDecoder().decode(body));
    if (!isProofJob(event)) return delivered;

    await env.RUNNER_PROOF.getByName(instanceName).start(String(event.workflow_job.id));
    return delivered;
}

export default {
    async fetch(request: Request, env: Env) {
        const { pathname } = new URL(request.url);
        if (pathname === '/status' && request.method === 'GET') return status(request, env);
        if (pathname === '/github/webhook' && request.method === 'POST') return webhook(request, env);

        return new Response(null, { status: 404 });
    },
} satisfies ExportedHandler<Env>;
