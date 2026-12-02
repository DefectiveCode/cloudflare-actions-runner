import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHash, pbkdf2Sync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import { livePath, sessionCookie, sessionEnded, signedOutMessage } from '../app/lib/session';
import type { Coordinator } from '../app/server/coordinator';
import { bundle, coordinator, start, storage } from './runtime';

type Rows = Record<string, unknown>[];
type Sql = { exec(sql: string, ...values: unknown[]): Promise<Rows> };

const code = 'AAAA-BBBB-CCCC';
const email = 'owner@example.com';
const password = 'correct horse battery';
const client = '203.0.113.7';
const persisted: string[] = [];
const runtimes: Miniflare[] = [];
let worker: string;
let testing: string;
let legacy: string;

function deploy(script: string, persistence: string, className = 'Coordinator') {
    const runtime = start(script, {
        bindings: { CF_VERSION_METADATA: { id: 'first' } },
        durableObjects: { COORDINATOR: { className, useSQLite: true } },
        resourcePersistencePath: persistence,
    });
    runtimes.push(runtime);
    return runtime;
}

async function scratch() {
    const directory = await mkdtemp(`${tmpdir()}/auth-`);
    persisted.push(directory);
    return directory;
}

beforeAll(async () => {
    const build = Bun.spawn(['bun', 'run', '--bun', 'vite', 'build'], { stdout: 'ignore', stderr: 'ignore' });
    expect(await build.exited).toBe(0);
    worker = await bundle('dist/server/index.js');
    testing = await bundle('tests/fixture.ts');
    legacy = await bundle('tests/legacy/fixture.ts');
}, 180_000);

afterAll(async () => {
    await Promise.all(runtimes.map((runtime) => runtime.dispose()));
    await Promise.all(persisted.map((directory) => rm(directory, { recursive: true, force: true })));
});

const digestHex = (value: string) => createHash('sha256').update(value).digest('hex');

const seedCode = (sql: Sql, value = code) =>
    sql.exec(`INSERT INTO setup_code (hash, expires_at) VALUES (X'${digestHex(value)}', ${Date.now() + 60_000})`);

function authCall(base: URL, path: string, body: object, headers: Record<string, string> = {}) {
    return fetch(new URL(`/api/auth/${path}`, base), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base.origin, 'cf-connecting-ip': client, ...headers },
        body: JSON.stringify(body),
    });
}

const signUp = (base: URL, setupCode: string | undefined, headers?: Record<string, string>) =>
    authCall(base, 'sign-up/email', { name: 'Owner', email, password, setupCode }, headers);

const signIn = (base: URL, secret = password, headers?: Record<string, string>) =>
    authCall(base, 'sign-in/email', { email, password: secret }, headers);

const cookieOf = (response: Response) => response.headers.get('Set-Cookie')!.split(';')[0];

async function shape(sql: Sql) {
    const tables = (await sql.exec(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__*' ORDER BY name"
    )) as {
        name: string;
        sql: string;
    }[];
    const result: Record<string, unknown> = {};
    for (const { name, sql: ddl } of tables) {
        const columns = await sql.exec(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_xinfo('${name}') ORDER BY cid`);
        const indexes = (await sql.exec(`SELECT name, "unique", origin FROM pragma_index_list('${name}')`)) as {
            name: string;
            unique: number;
            origin: string;
        }[];
        const described = await Promise.all(
            indexes.map(async (index) => {
                const info = (await sql.exec(`SELECT name FROM pragma_index_info('${index.name}') ORDER BY seqno`)) as { name: string }[];
                return `${index.origin}:${index.unique}:${info.map(({ name: column }) => column).join(',')}`;
            })
        );
        const foreign = await sql.exec(`SELECT "table", "from", "to", on_delete FROM pragma_foreign_key_list('${name}')`);
        result[name] = { columns, indexes: described.sort(), foreign, checks: (ddl.match(/CHECK/g) ?? []).length };
    }
    return result;
}

const master = (sql: Sql) =>
    sql.exec("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB '_cf*' AND name NOT GLOB '__*' ORDER BY name");

test('migrations: bundled drizzle migrations apply at construction and are a no-op on a database from today’s bootstrap', async () => {
    const directory = await scratch();
    const before = deploy(legacy, directory);
    await (await coordinator(before, 'upgrade')).issueSetupCode();
    const legacySql = (await storage(before, 'Coordinator', 'upgrade')) as Sql;
    await legacySql.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    await legacySql.exec("INSERT INTO deliveries (id, received_at) VALUES ('d-1', 1)");
    await legacySql.exec("INSERT INTO labels (repo_id, label, failures) VALUES (7, 'small', 2)");
    const bootstrapped = await master(legacySql);
    expect(bootstrapped.length).toBe(18);
    await before.dispose();

    const after = deploy(worker, directory);
    await (await coordinator(after, 'upgrade')).issueSetupCode();
    await (await coordinator(after, 'fresh')).issueSetupCode();
    const upgraded = (await storage(after, 'Coordinator', 'upgrade')) as Sql;
    const fresh = (await storage(after, 'Coordinator', 'fresh')) as Sql;

    expect(await upgraded.exec('SELECT repo_id, full_name FROM repositories')).toEqual([{ repo_id: 7, full_name: 'acme/widgets' }]);
    expect(await upgraded.exec('SELECT id FROM deliveries')).toEqual([{ id: 'd-1' }]);
    expect(await upgraded.exec('SELECT failures FROM labels')).toEqual([{ failures: 2 }]);

    const upgradedMaster = await master(upgraded);
    const unchanged = bootstrapped.every((row) => upgradedMaster.some((now) => now.name === row.name && now.sql === row.sql));
    expect(unchanged).toBe(true);

    const applied = await fresh.exec('SELECT name FROM __drizzle_migrations ORDER BY id');
    expect(applied).toEqual(await upgraded.exec('SELECT name FROM __drizzle_migrations ORDER BY id'));
    expect(applied).toHaveLength(2);
    expect(await shape(upgraded)).toEqual(await shape(fresh));
    const tables = Object.keys(await shape(fresh));
    expect(tables).toEqual(expect.arrayContaining(['owner', 'launches', 'jobs', 'user', 'session', 'account', 'verification', 'rate_limit']));
    console.log('migration format', { applied, tables });
}, 60_000);

test('auth in the coordinator: gated sign-up, PBKDF2, host-only cookie, RPC session, live socket and sign-out', async () => {
    const runtime = deploy(worker, await scratch());
    const base = await runtime.ready;
    const owner = await coordinator(runtime);
    const sql = (await storage(runtime)) as Sql;
    const issued = (await owner.issueSetupCode()).code!;

    expect((await signUp(base, undefined)).status).toBe(403);
    expect((await signUp(base, 'ZZZZ-ZZZZ-ZZZZ')).status).toBe(403);
    expect(await sql.exec('SELECT id FROM user')).toEqual([]);

    const created = await signUp(base, issued.toLowerCase());
    expect(created.status).toBe(200);
    const setCookie = created.headers.get('Set-Cookie')!;
    console.log('Set-Cookie:', setCookie);
    expect(setCookie.startsWith(`${sessionCookie}=`)).toBe(true);
    expect(sessionCookie.startsWith('__Host-')).toBe(true);
    for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) expect(setCookie).toContain(attribute);
    expect(setCookie).not.toMatch(/Domain=/i);
    expect(setCookie.match(/__Host-|better-auth/g)).toEqual(['__Host-']);
    expect(await sql.exec('SELECT 1 FROM setup_code')).toEqual([]);

    await seedCode(sql);
    expect((await signUp(base, code)).status).toBe(403);
    expect(await sql.exec('SELECT email FROM user')).toEqual([{ email }]);
    expect((await owner.issueSetupCode()).claimed).toBe(true);

    const [{ password: stored }] = (await sql.exec("SELECT password FROM account WHERE provider_id = 'credential'")) as { password: string }[];
    const [salt, hash] = stored.split(':');
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(pbkdf2Sync(password, Buffer.from(salt, 'hex'), 100_000, 32, 'sha256').toString('hex')).toBe(hash);
    expect((await signIn(base, 'wrong password here')).status).toBe(401);

    const signedIn = await signIn(base);
    expect(signedIn.status).toBe(200);
    const cookie = cookieOf(signedIn);
    expect(await owner.authSession(new Headers({ Cookie: cookie }))).toMatchObject({ email });
    expect(await owner.authSession(new Headers({ Cookie: `${sessionCookie}=forged` }))).toBeNull();
    expect(await owner.authSession(new Headers())).toBeNull();

    const upgrade = (headers: Record<string, string>) =>
        runtime.dispatchFetch(`${base.origin}${livePath}`, { headers: { Upgrade: 'websocket', Origin: base.origin, ...headers } });
    expect((await upgrade({})).status).toBe(401);
    expect((await upgrade({ Cookie: `${sessionCookie}=forged` })).status).toBe(401);
    const other = cookieOf(await signIn(base));
    const connect = async (headers: Record<string, string>) => {
        const response = await upgrade(headers);
        expect(response.status).toBe(101);
        const socket = response.webSocket!;
        const messages: string[] = [];
        const closed = Promise.withResolvers<number>();
        socket.addEventListener('message', ({ data }) => messages.push(String(data)));
        socket.addEventListener('close', ({ code: closeCode }) => closed.resolve(closeCode));
        socket.accept();
        return { socket, messages, closed: closed.promise };
    };
    const leaving = await connect({ Cookie: cookie });
    const staying = await connect({ Cookie: other });

    const out = await authCall(base, 'sign-out', {}, { Cookie: cookie });
    expect(out.status).toBe(200);
    expect(await leaving.closed).toBe(sessionEnded);
    expect(leaving.messages).toEqual([signedOutMessage]);
    expect(await owner.authSession(new Headers({ Cookie: cookie }))).toBeNull();
    expect(await owner.authSession(new Headers({ Cookie: other }))).toMatchObject({ email });
    expect(staying.messages).toEqual([]);
    staying.socket.close();
}, 90_000);

test('two concurrent sign-ups with one valid setup code create exactly one owner', async () => {
    const runtime = deploy(worker, await scratch());
    const base = await runtime.ready;
    await (await coordinator(runtime)).issueSetupCode();
    const sql = (await storage(runtime)) as Sql;
    await seedCode(sql);
    const results = await Promise.all([
        signUp(base, code),
        authCall(base, 'sign-up/email', { name: 'Other', email: 'other@example.com', password, setupCode: code }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 403]);
    expect(await sql.exec('SELECT 1 FROM user')).toHaveLength(1);
}, 60_000);

test('sign-in attempts are limited per client address in the database and survive a restart', async () => {
    const directory = await scratch();
    let runtime = deploy(worker, directory);
    let base = await runtime.ready;
    const owner = await coordinator(runtime);
    const sql = (await storage(runtime)) as Sql;
    await signUp(base, (await owner.issueSetupCode()).code!);

    const wrong = () => signIn(base, 'wrong password here', { 'cf-connecting-ip': '198.51.100.9' });
    const statuses = await Promise.all(Array.from({ length: 7 }, wrong));
    console.log(
        'statuses',
        statuses.map(({ status }) => status)
    );
    expect(statuses.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(statuses.filter(({ status }) => status === 429)).toHaveLength(2);
    expect(statuses.find(({ status }) => status === 429)!.headers.get('X-Retry-After')).not.toBeNull();
    expect((await sql.exec('SELECT key, count FROM rate_limit')).length).toBeGreaterThan(0);
    expect((await signIn(base, password, { 'cf-connecting-ip': '198.51.100.10' })).status).toBe(200);

    await runtime.dispose();
    runtime = deploy(worker, directory);
    base = await runtime.ready;
    expect((await signIn(base, password, { 'cf-connecting-ip': '198.51.100.9' })).status).toBe(429);
    expect((await signIn(base, password, { 'cf-connecting-ip': '198.51.100.11' })).status).toBe(200);
}, 90_000);

test('webhook and alarm paths never construct the auth instance; the first auth request does', async () => {
    const runtime = deploy(testing, await scratch(), 'TestCoordinator');
    const base = await runtime.ready;
    const owner = (await coordinator(runtime)) as unknown as {
        authBuilt(): Promise<boolean>;
        tick(): Promise<void>;
        issueSetupCode(): Promise<{ code: string | null }>;
        fetch(url: string, init: RequestInit): Promise<Response>;
    };
    const stub = (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName('installation') as unknown as typeof owner;
    await stub.tick();
    await stub.issueSetupCode();
    expect(await stub.authBuilt()).toBe(false);
    const response = await stub.fetch(`${base.origin}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: base.origin },
        body: JSON.stringify({ name: 'Owner', email, password, setupCode: 'AAAA-AAAA-AAAA' }),
    });
    expect(response.status).toBe(403);
    expect(await stub.authBuilt()).toBe(true);
}, 60_000);

test('repository methods run inside transactionSync and roll back together on throw', async () => {
    const runtime = deploy(testing, await scratch(), 'TestCoordinator');
    const stub = (await coordinator(runtime)) as unknown as Coordinator & {
        admitInTransaction(launches: object[], limit: number, fail: boolean): Promise<{ outcome: unknown; names: string[] }>;
    };
    const launch = (name: string) => ({ name, repoId: 1, label: 'small', profile: 'small', launchedAt: 1, pickupBy: 2, stopBy: 3 });
    const failed = await stub.admitInTransaction([launch('a'), launch('b')], 5, true);
    expect(failed).toEqual({ outcome: 'Rollback fixture', names: [] });
    const limited = await stub.admitInTransaction([launch('a'), launch('b'), launch('c')], 2, false);
    expect(limited).toEqual({ outcome: [true, true, false], names: ['a', 'b'] });
}, 60_000);
