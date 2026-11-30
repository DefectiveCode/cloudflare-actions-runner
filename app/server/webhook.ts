import { Webhooks, type EmitterWebhookEvent } from '@octokit/webhooks';
import { isUtf8 } from 'node:buffer';
import { installation } from './coordinator';
import type { Env } from './env';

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

    webhooks.on('workflow_run', ({ payload }) => coordinator.recordRun(id, payload.repository, payload.workflow_run));
    webhooks.on('workflow_job', ({ payload }) => coordinator.recordJob(id, payload.repository, payload.workflow_job));
    webhooks.on(['installation', 'installation_repositories'], ({ payload }) =>
        payload.action === 'deleted' || payload.action === 'suspend'
            ? coordinator.disconnectInstallation(payload.installation.id)
            : coordinator.connectInstallation(payload.installation.id)
    );
    await webhooks.receive({ id, name: request.headers.get('X-GitHub-Event'), payload: JSON.parse(body) } as EmitterWebhookEvent);
    return new Response(null, { status: 204 });
}
