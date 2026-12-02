import { afterAll, beforeAll, expect, test } from 'bun:test';
import { generateDrizzleJson } from 'drizzle-kit/payload/sqlite';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { createHash, pbkdf2Sync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { DurableObjectStorageHandle, Miniflare } from 'miniflare';
import * as schema from '../app/server/schema';
import { bundle, coordinator, password, persisted, storage } from './runtime';

const empty = `import { DurableObject } from 'cloudflare:workers';
export class Coordinator extends DurableObject {}
export default {};`;

let directory: string;
let current: string;
let runtime: Miniflare;

async function redeploy(script: string, bindings?: Record<string, unknown>) {
    await runtime?.dispose();
    runtime = persisted(script, directory, bindings);
}

beforeAll(async () => {
    directory = await mkdtemp(`${tmpdir()}/migrations-`);
    current = await bundle('tests/fixture.ts');
});

afterAll(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
});

const userTables = "name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__*'";

async function shape(sql: DurableObjectStorageHandle) {
    const tables = await sql.exec<{ name: string; sql: string }>(
        `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND ${userTables} ORDER BY name`
    );
    const described = await Promise.all(
        tables.map(async ({ name, sql: ddl }) => {
            const columns = await sql.exec(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_xinfo('${name}') ORDER BY cid`);
            const indexes = await sql.exec<{ name: string; unique: number; origin: string }>(
                `SELECT name, "unique", origin FROM pragma_index_list('${name}')`
            );
            const keys = await Promise.all(
                indexes.map(async (index) => {
                    const info = await sql.exec<{ name: string }>(`SELECT name FROM pragma_index_info('${index.name}') ORDER BY seqno`);
                    const named = index.origin === 'c' ? index.name : '';
                    return `${named}:${index.origin}:${index.unique}:${info.map((column) => column.name).join(',')}`;
                })
            );
            const foreign = await sql.exec(`SELECT "table", "from", "to", on_delete FROM pragma_foreign_key_list('${name}')`);
            const checks = (ddl.match(/CHECK\s*\((?:[^()]|\([^()]*\))*\)/gi) ?? []).map((check) => check.replace(/\s/g, '')).sort();
            return [name, { columns, indexes: keys.sort(), foreign, checks }] as const;
        })
    );
    return Object.fromEntries(described);
}

const definitions = (sql: DurableObjectStorageHandle) =>
    sql.exec(`SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND ${userTables} ORDER BY name`);

const applied = (sql: DurableObjectStorageHandle) => sql.exec('SELECT name FROM __drizzle_migrations ORDER BY id');

type Entity = { entityType: string; table?: string; name: string; notNull?: boolean; columns?: string[] };

async function committedDdl() {
    const latest = [...new Bun.Glob('drizzle/*/snapshot.json').scanSync('.')].sort().at(-1)!;
    return (JSON.parse(await Bun.file(latest).text()) as { ddl: Entity[] }).ddl;
}

const byEntity = (entities: Entity[]) => {
    const key = ({ entityType, table, name }: Entity) => `${entityType}:${table}:${name}`;
    return [...entities].sort((a, b) => key(a).localeCompare(key(b)));
};

const records = async (sql: DurableObjectStorageHandle) => ({
    owner: await sql.exec('SELECT id, hex(hash) AS hash, hex(salt) AS salt, iterations, created_at FROM owner'),
    app: await sql.exec('SELECT * FROM app'),
    jobs: await sql.exec('SELECT * FROM jobs'),
    repositories: await sql.exec('SELECT * FROM repositories'),
    deliveries: await sql.exec('SELECT * FROM deliveries'),
    labels: await sql.exec('SELECT * FROM labels'),
    launches: await sql.exec('SELECT * FROM launches'),
});

test('the baseline migration adopts a database from the previous bootstrap without changing its rows or schema', async () => {
    await redeploy(empty);
    const seeded = await storage(runtime, 'Coordinator', 'upgrade');
    await seeded.exec(await Bun.file('tests/legacy/bootstrap.sql').text());
    const token = 'signed-in-before-the-upgrade';
    await seeded.exec(
        `INSERT INTO sessions (id, created_at, expires_at) VALUES (X'${createHash('sha256').update(token).digest('hex')}', 1, ${Date.now() + 60_000})`
    );
    const salt = Buffer.alloc(16, 7);
    await seeded.exec(
        `INSERT INTO owner (id, hash, salt, iterations, created_at) VALUES (1, X'${pbkdf2Sync(password, salt, 100_000, 32, 'sha256').toString('hex')}', X'${salt.toString('hex')}', 100000, 1)`
    );
    await seeded.exec(
        "INSERT INTO app (id, app_id, slug, owner, client_id, private_key, webhook_secret, installation_id) VALUES (1, 5, 'runner-app', 'acme', 'client', 'private-key', 'webhook-secret', 11)"
    );
    await seeded.exec(
        "INSERT INTO jobs (repo_id, job_id, attempt, run_id, name, label, status, queued_at, misses) VALUES (7, 21, 1, 31, 'build', 'small', 'completed', 1, 2)"
    );
    await seeded.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    await seeded.exec("INSERT INTO deliveries (id, received_at) VALUES ('d-1', 1)");
    await seeded.exec("INSERT INTO labels (repo_id, label, failures) VALUES (7, 'small', 2)");
    await seeded.exec(
        "INSERT INTO launches (name, repo_id, label, runner_id, profile, launched_at, pickup_by, stop_by, stopped_at) VALUES ('runner-1', 7, 'small', 3, 'standard-1', 1, 2, 3, 4)"
    );
    const rows = await records(seeded);
    expect(Object.values(rows).map((table) => table.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    const bootstrapped = await definitions(seeded);
    expect(bootstrapped).toHaveLength(18);

    await redeploy(current);
    const upgradedOwner = await coordinator(runtime, 'upgrade');
    expect(await upgradedOwner.session(token)).toBe(true);
    expect(await upgradedOwner.signIn(password, 'owner')).toHaveProperty('token');
    await (await coordinator(runtime, 'fresh')).issueSetupCode();
    const upgraded = await storage(runtime, 'Coordinator', 'upgrade');
    const fresh = await storage(runtime, 'Coordinator', 'fresh');

    expect(await records(upgraded)).toEqual(rows);
    expect(await definitions(upgraded)).toEqual(bootstrapped);
    expect(await shape(upgraded)).toEqual(await shape(fresh));
    expect(Object.keys(await shape(fresh))).toHaveLength(13);
    expect(await applied(fresh)).toHaveLength(1);
    expect(await applied(upgraded)).toEqual(await applied(fresh));
});

test('the latest committed snapshot is exactly what drizzle-kit builds from the schema', async () => {
    const built = await generateDrizzleJson(schema);

    expect(byEntity(await committedDdl())).toEqual(byEntity(built.ddl as Entity[]));
});

test('every column of a migrated database keeps the nullability and primary key the schema and latest snapshot declare', async () => {
    await redeploy(current);
    await (await coordinator(runtime, 'columns')).issueSetupCode();
    const sql = await storage(runtime, 'Coordinator', 'columns');
    const nullableKeys = [
        'app.id',
        'github_states.hash',
        'owner.id',
        'repositories.repo_id',
        'reset_versions.version',
        'sessions.id',
        'setup_code.hash',
    ];
    const declared = Object.values(schema).flatMap((table) => {
        const { name, columns, primaryKeys } = getTableConfig(table);
        const composite = primaryKeys.flatMap((key) => key.columns.map((column) => column.name));
        return columns.map((column) => ({
            column: `${name}.${column.name}`,
            notNull: column.notNull && !nullableKeys.includes(`${name}.${column.name}`),
            primary: column.primary || composite.includes(column.name),
        }));
    });
    const tables = await sql.exec<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND ${userTables}`);
    const migrated = await Promise.all(
        tables.map(async ({ name }) => {
            const columns = await sql.exec<{ name: string; notnull: number; pk: number }>(
                `SELECT name, "notnull", pk FROM pragma_table_info('${name}')`
            );
            return columns.map((column) => ({ column: `${name}.${column.name}`, notNull: column.notnull === 1, primary: column.pk > 0 }));
        })
    );
    const byColumn = (a: { column: string }, b: { column: string }) => a.column.localeCompare(b.column);
    const ddl = await committedDdl();
    const keys = ddl.filter(({ entityType }) => entityType === 'pks');
    const snapshot = ddl
        .filter(({ entityType }) => entityType === 'columns')
        .map(({ table, name, notNull }) => ({
            column: `${table}.${name}`,
            notNull: notNull!,
            primary: keys.some((key) => key.table === table && key.columns!.includes(name)),
        }));

    expect(migrated.flat().sort(byColumn)).toEqual(declared.sort(byColumn));
    expect(migrated.flat().sort(byColumn)).toEqual(snapshot.sort(byColumn));
});

test('uninstall and RESET_OWNER work on a migrated database', async () => {
    await redeploy(current, { RESET_OWNER: 'true', CF_VERSION_METADATA: { id: 'reset' } });
    const owner = await coordinator(runtime, 'uninstall');
    expect((await owner.issueSetupCode()).claimed).toBe(false);
    const sql = await storage(runtime, 'Coordinator', 'uninstall');
    expect(await sql.exec('SELECT version FROM reset_versions')).toEqual([{ version: 'reset' }]);
    await sql.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    const migrated = await shape(sql);

    await owner.uninstall();

    expect(await shape(sql)).toEqual(migrated);
    expect(await applied(sql)).toHaveLength(1);
    expect(await sql.exec('SELECT 1 FROM repositories')).toEqual([]);
    expect((await owner.issueSetupCode()).code).not.toBeNull();
});
