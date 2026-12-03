import { expect } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { toJSON } from 'seroval';
import { bundle, coordinator, start } from './runtime';

export const email = 'owner@example.com';
export const password = 'correct horse battery';

const functions: Record<string, string> = {};
let script: string;

export async function buildApp() {
    const build = Bun.spawn(['bun', 'run', '--bun', 'vite', 'build'], { stdout: 'ignore', stderr: 'ignore' });
    expect(await build.exited).toBe(0);
    for await (const file of new Bun.Glob('dist/server/assets/worker-entry-*.js').scan()) {
        for (const [, id, name] of (await Bun.file(file).text()).matchAll(/"([0-9a-f]{64})": \{\s+functionName: "(\w+)_createServerFn_handler"/g)) {
            functions[name] = id;
        }
    }
    script = await bundle('dist/server/index.js');
}

export function deploy({ bindings, ...options }: Record<string, unknown> = {}) {
    return start(script, {
        ...options,
        assets: { directory: 'dist/client', binding: 'ASSETS', routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true } },
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...(bindings as object) },
        durableObjects: {
            COORDINATOR: { className: 'Coordinator', useSQLite: true },
        },
    });
}

export function call(base: URL, name: string, method: 'GET' | 'POST', headers: Record<string, string>, data?: unknown) {
    const url = new URL(`/_serverFn/${functions[name]}`, base);
    const payload = data ? JSON.stringify(toJSON({ data })) : undefined;
    if (payload && method === 'GET') url.searchParams.set('payload', payload);
    return fetch(url, {
        method,
        redirect: 'manual',
        headers: { 'x-tsr-serverFn': 'true', Origin: base.origin, ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: method === 'POST' ? payload : undefined,
    });
}

type AuthOptions = { method?: 'GET' | 'POST'; body?: object; cookie?: string; headers?: Record<string, string> };

export function authRequest(origin: string, path: string, { method = 'POST', body, cookie, headers }: AuthOptions = {}): [string, RequestInit] {
    return [
        `${origin}/api/auth/${path}`,
        {
            method,
            redirect: 'manual',
            headers: {
                'Content-Type': 'application/json',
                Origin: origin,
                'cf-connecting-ip': '203.0.113.7',
                ...(cookie ? { Cookie: cookie } : {}),
                ...headers,
            },
            body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
        },
    ];
}

export const auth = (base: URL, path: string, options?: AuthOptions) => fetch(...authRequest(base.origin, path, options));

export const cookiesOf = (response: Response) =>
    response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; ');

export const signUp = (base: URL, setupCode: string | undefined, address = email, headers?: Record<string, string>) =>
    auth(base, 'sign-up/email', { body: { name: 'owner', email: address, password, setupCode }, headers });

export const signIn = (base: URL, secret = password, headers?: Record<string, string>) =>
    auth(base, 'sign-in/email', { body: { email, password: secret }, headers });

export async function claim(runtime: Miniflare) {
    const owner = await coordinator(runtime);
    const base = await runtime.ready;
    const response = await signUp(base, (await owner.issueSetupCode()).code!);
    expect(response.status).toBe(200);
    return { owner, base, cookie: cookiesOf(response) };
}

export const stateIn = (text: string) => text.match(/state=([0-9a-f]{64})/)![1];

export const startManifest = async (base: URL, cookie: string) =>
    (await call(base, 'startManifest', 'POST', { Cookie: cookie }, { organization: 'DefectiveCode', name: 'runner-defectivecode' })).text();

export async function visit(base: URL, path: string, cookie?: string) {
    const response = await fetch(new URL(path, base), { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
    return [response.status, response.headers.get('Location'), await response.text()] as const;
}

export const registerApp = async (base: URL, cookie: string) =>
    visit(base, `/github/created?code=good-code&state=${stateIn(await startManifest(base, cookie))}`, cookie);
