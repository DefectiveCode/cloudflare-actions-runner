import { createHmac } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Coordinator } from '../app/server/coordinator';
import { webhookSecret } from './payloads';

type Options = Parameters<typeof convertV4MiniflareOptions>[0];

const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };

export const password = 'correct horse battery';

export async function bundle(entrypoint: string) {
    const build = await Bun.build({ entrypoints: [entrypoint], target: 'node', external: ['cloudflare:*'], loader: { '.sql': 'text' } });
    return build.outputs[0].text();
}

export function start(script: string, options: Record<string, unknown>) {
    return new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            script,
            cf: false,
            unsafeInspectDurableObjects: true,
            compatibilityDate: config.compatibility_date,
            compatibilityFlags: config.compatibility_flags,
            ...options,
        } as Options)
    );
}

export function persisted(script: string, resourcePersistencePath: string, bindings: Record<string, unknown> = {}) {
    return start(script, {
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...bindings },
        durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
        resourcePersistencePath,
    });
}

export async function coordinator(runtime: Miniflare, name = 'installation') {
    return (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName(name) as unknown as Coordinator;
}

export function storage(runtime: Miniflare, className = 'Coordinator', name = 'installation') {
    return runtime.unsafeGetDurableObjectStorage('', className, { name });
}

export function deliver(
    origin: URL,
    event: string,
    delivery: string,
    payload: unknown,
    options: { secret?: string; body?: BodyInit; signedBody?: string | Uint8Array; signature?: string } = {}
) {
    const body = JSON.stringify(payload, null, 2);
    const signature = createHmac('sha256', options.secret ?? webhookSecret)
        .update(options.signedBody ?? body)
        .digest('hex');
    return fetch(new URL('/github/webhook', origin), {
        method: 'POST',
        body: options.body ?? body,
        headers: {
            'X-GitHub-Event': event,
            'X-GitHub-Delivery': delivery,
            'X-Hub-Signature-256': options.signature ?? `sha256=${signature}`,
        },
    });
}

export async function claim(runtime: Miniflare, name?: string) {
    const owner = await coordinator(runtime, name);
    const { code } = await owner.issueSetupCode();
    const { token } = (await owner.claim(code!, password, 'owner')) as { token: string };
    return { owner, token };
}
