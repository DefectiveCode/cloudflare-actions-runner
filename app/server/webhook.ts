import type { components } from '@octokit/openapi-webhooks-types';
import { Webhooks } from '@octokit/webhooks';
import { installationName } from './coordinator';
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

export async function webhook(request: Request, env: Env) {
    const coordinator = env.COORDINATOR.getByName(installationName);
    const body = await request.text();
    const secret = await coordinator.webhookSecret();
    const signature = request.headers.get('X-Hub-Signature-256');
    if (!secret || !body || !signature || !/^sha256=[0-9a-f]{64}$/.test(signature) || !(await new Webhooks({ secret }).verify(body, signature)))
        return new Response(null, { status: 401 });

    const delivered = new Response(null, { status: 204 });
    const name = request.headers.get('X-GitHub-Event');
    const delivery = request.headers.get('X-GitHub-Delivery')!;
    if (name === 'workflow_run') {
        const event: components['schemas']['webhook-workflow-run-requested'] = JSON.parse(body);
        await coordinator.recordRun(delivery, event.repository.id, event.workflow_run);
    }
    if (name !== 'workflow_job') return delivered;

    const event: components['schemas']['webhook-workflow-job-queued'] = JSON.parse(body);
    await coordinator.recordJob(delivery, event.repository.id, event.workflow_job);
    if (!isProofJob(event)) return delivered;

    await env.RUNNER_PROOF.getByName(instanceName).start(String(event.workflow_job.id));
    return delivered;
}
