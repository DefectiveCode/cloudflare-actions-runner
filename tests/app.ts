import { expect } from 'bun:test';
import { toJSON } from 'seroval';
import { bundle, start } from './runtime';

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
