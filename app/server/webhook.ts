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
    const app = await coordinator.webhookApp();
    if (!app || !body) return new Response(null, { status: 401 });
    const { origin } = new URL(request.url);
    const webhooks = new Webhooks({ secret: app.secret });
    if (!(await webhooks.verify(body, signature))) return new Response(null, { status: 401 });

    const installed = (payload: { installation?: { id: number } }) => payload.installation?.id === app.installationId;
    webhooks.on('workflow_run', async ({ payload }) => {
        if (installed(payload)) await coordinator.recordRun(id, payload.repository, payload.workflow_run, origin);
    });
    webhooks.on('workflow_job', async ({ payload }) => {
        if (installed(payload)) await coordinator.recordJob(id, payload.repository, payload.workflow_job, origin);
    });
    webhooks.on('installation_repositories', ({ payload }) => coordinator.refreshInstallation(payload.installation.id));
    webhooks.on('installation.deleted', ({ payload }) => coordinator.disconnectInstallation(payload.installation.id));
    webhooks.on(['installation.new_permissions_accepted', 'installation.suspend', 'installation.unsuspend'], ({ payload }) =>
        coordinator.refreshAccess(payload.installation.id)
    );
    await webhooks.receive({ id, name: request.headers.get('X-GitHub-Event'), payload: JSON.parse(body) } as EmitterWebhookEvent);
    return new Response(null, { status: 204 });
}
