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
        if (container?.running) {
            void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(lifetimeMs));
        }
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
        container.start({ env: { JIT_CONFIG: this.env.JIT_CONFIG }, enableInternet: true });
        await container.setInactivityTimeout(lifetimeMs);
    }

    async status() {
        const launch = await this.ctx.storage.get<Launch>('launch');
        const info = await this.ctx.container!.inspect();
        return { jobId: launch?.jobId ?? null, startedAt: launch?.startedAt ?? null, state: info === null ? 'stopped' : 'running' };
    }

    async alarm() {
        await this.ctx.container!.destroy();
    }
}

async function signedByGitHub(body: ArrayBuffer, signature: string | null, secret?: string) {
    if (!secret || !signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('HMAC', key, Uint8Array.fromHex(signature.slice(7)), body);
}

export default {
    async fetch(request: Request, env: Env) {
        const { pathname } = new URL(request.url);
        if (pathname === '/status' && request.method === 'GET') {
            const expected = encoder.encode(`Bearer ${env.STATUS_TOKEN}`);
            const actual = encoder.encode(request.headers.get('Authorization') ?? '');
            if (!env.STATUS_TOKEN || actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected)) {
                return new Response(null, { status: 401 });
            }
            const status = await env.RUNNER_PROOF.getByName(instanceName).status();
            return Response.json(status, { headers: { 'Cache-Control': 'no-store' } });
        }
        if (pathname !== '/github/webhook' || request.method !== 'POST') return new Response(null, { status: 404 });

        const body = await request.arrayBuffer();
        if (!(await signedByGitHub(body, request.headers.get('X-Hub-Signature-256'), env.WEBHOOK_SECRET))) return new Response(null, { status: 401 });

        if (request.headers.get('X-GitHub-Event') === 'workflow_job') {
            const event: components['schemas']['webhook-workflow-job-queued'] = JSON.parse(new TextDecoder().decode(body));
            const job = event?.workflow_job;
            if (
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
            ) {
                await env.RUNNER_PROOF.getByName(instanceName).start(String(job.id));
            }
        }
        return new Response(null, { status: 204 });
    },
} satisfies ExportedHandler<Env>;
