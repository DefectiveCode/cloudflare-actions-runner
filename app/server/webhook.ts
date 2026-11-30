import { Webhooks, type EmitterWebhookEvent } from '@octokit/webhooks';
import { isUtf8 } from 'node:buffer';
import { hasRunnerLabel, installation } from './coordinator';
import type { Env } from './runner';

const instanceName = 'proof';
const encoder = new TextEncoder();

export async function status(request: Request, env: Env) {
    const expected = encoder.encode(`Bearer ${env.STATUS_TOKEN}`);
    const actual = encoder.encode(request.headers.get('Authorization') ?? '');
    if (!env.STATUS_TOKEN || actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected))
        return new Response(null, { status: 401 });

    return Response.json(await env.RUNNER_PROOF.getByName(instanceName).status(), { headers: { 'Cache-Control': 'no-store' } });
}

function isProofJob(event: EmitterWebhookEvent<'workflow_job.queued'>['payload']) {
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
        hasRunnerLabel(job)
    );
}

export async function webhook(request: Request, env: Env) {
    const signature = request.headers.get('X-Hub-Signature-256');
    if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return new Response(null, { status: 401 });
    const id = request.headers.get('X-GitHub-Delivery');
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!id || !isUtf8(bytes)) return new Response(null, { status: 400 });

    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const coordinator = installation(env);
    const secret = await coordinator.webhookSecret();
    if (!secret || !body) return new Response(null, { status: 401 });
    const webhooks = new Webhooks({ secret });
    if (!(await webhooks.verify(body, signature))) return new Response(null, { status: 401 });

    webhooks.on('workflow_run', ({ payload }) => coordinator.recordRun(id, payload.repository.id, payload.workflow_run));
    webhooks.on('workflow_job', ({ payload }) => coordinator.recordJob(id, payload.repository.id, payload.workflow_job));
    webhooks.on('workflow_job.queued', async ({ payload }) => {
        if (isProofJob(payload)) await env.RUNNER_PROOF.getByName(instanceName).start(String(payload.workflow_job.id));
    });
    await webhooks.receive({ id, name: request.headers.get('X-GitHub-Event'), payload: JSON.parse(body) } as EmitterWebhookEvent);
    return new Response(null, { status: 204 });
}
