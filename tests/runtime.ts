import { createHmac } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Coordinator } from '../app/server/coordinator';
import { webhookSecret } from './payloads';

type Options = Parameters<typeof convertV4MiniflareOptions>[0];

const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };

export const password = 'correct horse battery';
export const email = 'owner@example.com';
export const testOrigin = 'http://runner.test';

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

export function authRequest(
    origin: string,
    path: string,
    { body, cookie, headers }: { body?: object; cookie?: string; headers?: Record<string, string> } = {}
): [string, RequestInit] {
    return [
        `${origin}/api/auth/${path}`,
        {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'Content-Type': 'application/json',
                Origin: origin,
                'cf-connecting-ip': '203.0.113.7',
                ...(cookie ? { Cookie: cookie } : {}),
                ...headers,
            },
            body: JSON.stringify(body ?? {}),
        },
    ];
}

type Sendable = { fetch(url: string, init: RequestInit): Promise<Response> };

export const cookiesOf = (response: Response) =>
    response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; ');

export async function send(owner: Coordinator, path: string, options?: Parameters<typeof authRequest>[2]) {
    return (owner as unknown as Sendable).fetch(...authRequest(testOrigin, path, options));
}

export const signUp = (owner: Coordinator, setupCode: string | undefined, address = email) =>
    send(owner, 'sign-up/email', { body: { name: 'owner', email: address, password, setupCode } });

export const signIn = (owner: Coordinator, secret = password, headers?: Record<string, string>) =>
    send(owner, 'sign-in/email', { body: { email, password: secret }, headers });

export async function claim(runtime: Miniflare, name?: string) {
    const owner = await coordinator(runtime, name);
    const { code } = await owner.issueSetupCode();
    const response = await signUp(owner, code!);
    if (response.status !== 200) throw new Error(await response.text());
    return { owner, cookie: cookiesOf(response) };
}
