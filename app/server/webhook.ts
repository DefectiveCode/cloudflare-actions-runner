import type { components } from '@octokit/openapi-webhooks-types';
import type { Env } from './runner';

const instanceName = 'proof';
const encoder = new TextEncoder();

async function signedByGitHub(body: ArrayBuffer, signature: string | null, secret?: string) {
    if (!secret || !signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('HMAC', key, Uint8Array.fromHex(signature.slice(7)), body);
}

export async function status(request: Request, env: Env) {
    const expected = encoder.encode(`Bearer ${env.STATUS_TOKEN}`);
    const actual = encoder.encode(request.headers.get('Authorization') ?? '');
    if (!env.STATUS_TOKEN || actual.length !== expected.length || !crypto.subtle.timingSafeEqual(actual, expected)) {
        return new Response(null, { status: 401 });
    }
    const status = await env.RUNNER_PROOF.getByName(instanceName).status();
    return Response.json(status, { headers: { 'Cache-Control': 'no-store' } });
}

export async function webhook(request: Request, env: Env) {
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
}
