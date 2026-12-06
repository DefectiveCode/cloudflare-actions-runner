import { expect } from 'bun:test';
import type { Miniflare } from 'miniflare';
import { toJSON } from 'seroval';
import { claimCookie, sessionCookie } from '../app/lib/session';
import { fakeGitHub, privateKey, storedSecret } from './github-api';
import { bundle, coordinator, start, storage } from './runtime';

const functions: Record<string, string> = {};
let script: string;
let clients = 0;

let built: Promise<void> | undefined;

export const buildApp = () => (built ??= build());

async function build() {
    const vite = Bun.spawn(['bun', 'run', '--bun', 'vite', 'build'], { stdout: 'ignore', stderr: 'ignore' });
    expect(await vite.exited).toBe(0);
    for await (const file of new Bun.Glob('dist/server/assets/worker-entry-*.js').scan()) {
        for (const [, id, name] of (await Bun.file(file).text()).matchAll(/"([0-9a-f]{64})": \{\s+functionName: "(\w+)_createServerFn_handler"/g)) {
            functions[name] = id;
        }
    }
    script = await bundle('dist/server/index.js');
}

export function deploy({ bindings, ...options }: Record<string, unknown> = {}) {
    const github = fakeGitHub();
    return start(script, {
        outboundService: (request: Request) => github.handle(request),
        ...options,
        assets: { directory: 'dist/client', binding: 'ASSETS', routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true } },
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...(bindings as object) },
        durableObjects: {
            CONTROLLER: { className: 'Controller', useSQLite: true },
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

export function auth(base: URL, path: string, { method = 'POST', body, cookie, headers }: AuthOptions = {}) {
    const client = ++clients;
    return fetch(new URL(`/api/auth/${path}`, base), {
        method,
        redirect: 'manual',
        headers: {
            'Content-Type': 'application/json',
            Origin: base.origin,
            'cf-connecting-ip': `198.18.${client >> 8}.${client % 256}`,
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers,
        },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
}

export const cookiesOf = (response: Response) =>
    response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; ');

const cookieNamed = (response: Response, name: string) =>
    response.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(`${name}=`) && !cookie.includes('Max-Age=0'))
        ?.split(';')[0];

export async function startGitHubSignIn(base: URL, login: string, cookie?: string, callbackURL = '/') {
    const started = await auth(base, 'sign-in/social', { cookie, body: { provider: 'github', callbackURL, errorCallbackURL: '/sign-in' } });
    const url = new URL(((await started.json()) as { url: string }).url);
    const state = url.searchParams.get('state')!;
    const jar = [cookie, cookiesOf(started)].filter(Boolean).join('; ');
    const finish = async (value = state, cookies = jar) => {
        const returned = await fetch(new URL(`/api/auth/callback/github?code=${login}&state=${value}`, base), {
            redirect: 'manual',
            headers: { Cookie: cookies },
        });
        return { location: returned.headers.get('Location')!, cookie: cookieNamed(returned, sessionCookie) };
    };
    return { url, finish, cookies: cookiesOf(started) };
}

export async function authorize(base: URL, login: string, cookie?: string) {
    const { url, finish } = await startGitHubSignIn(base, login, cookie);
    return { url, ...(await finish()) };
}

export async function redeem(base: URL, code: string, headers: Record<string, string> = {}) {
    const response = await call(base, 'redeemSetupCode', 'POST', headers, { code });
    return { response, cookie: cookieNamed(response, claimCookie)! };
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

export async function claim(runtime: Miniflare) {
    const owner = await coordinator(runtime);
    const base = await runtime.ready;
    const claiming = (await redeem(base, (await owner.issueSetupCode()).code!)).cookie;
    await (
        await storage(runtime)
    ).exec(
        "INSERT INTO app (id, app_id, slug, owner, client_id, client_secret, private_key, webhook_secret) VALUES (1, 7, 'runner-test', 'DefectiveCode', 'client', 'oauth-client-secret', ?, ?)",
        privateKey('pkcs8'),
        storedSecret
    );
    const { cookie } = await authorize(base, 'owner', claiming);
    expect(cookie).toBeDefined();
    return { owner, base, cookie: cookie!, claiming };
}
