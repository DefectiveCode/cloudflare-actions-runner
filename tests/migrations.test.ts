import { afterAll, beforeAll, expect, test } from 'bun:test';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { Miniflare } from 'miniflare';
import * as schema from '../app/server/schema';
import { bundle, coordinator, start, storage } from './runtime';

type Sql = { exec(sql: string): Promise<Record<string, unknown>[]> };

const runtimes: Miniflare[] = [];
let directory: string;
let legacy: string;
let current: string;

function deploy(script: string, bindings: Record<string, unknown> = {}) {
    const runtime = start(script, {
        bindings: { CF_VERSION_METADATA: { id: 'first' }, ...bindings },
        durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
        resourcePersistencePath: directory,
    });
    runtimes.push(runtime);
    return runtime;
}

beforeAll(async () => {
    directory = await mkdtemp(`${tmpdir()}/migrations-`);
    legacy = await bundle('tests/legacy/bootstrap.ts');
    current = await bundle('tests/fixture.ts');
});

afterAll(async () => {
    await Promise.all(runtimes.map((runtime) => runtime.dispose()));
    await rm(directory, { recursive: true, force: true });
});

const userTables = "name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__*'";

async function shape(sql: Sql) {
    const tables = (await sql.exec(`SELECT name, sql FROM sqlite_master WHERE type = 'table' AND ${userTables} ORDER BY name`)) as {
        name: string;
        sql: string;
    }[];
    const described = await Promise.all(
        tables.map(async ({ name, sql: ddl }) => {
            const columns = await sql.exec(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_xinfo('${name}') ORDER BY cid`);
            const indexes = (await sql.exec(`SELECT name, "unique", origin FROM pragma_index_list('${name}')`)) as {
                name: string;
                unique: number;
                origin: string;
            }[];
            const keys = await Promise.all(
                indexes.map(async (index) => {
                    const info = (await sql.exec(`SELECT name FROM pragma_index_info('${index.name}') ORDER BY seqno`)) as { name: string }[];
                    const named = index.origin === 'c' ? index.name : '';
                    return `${named}:${index.origin}:${index.unique}:${info.map((column) => column.name).join(',')}`;
                })
            );
            const foreign = await sql.exec(`SELECT "table", "from", "to", on_delete FROM pragma_foreign_key_list('${name}')`);
            return [name, { columns, indexes: keys.sort(), foreign, checks: (ddl.match(/CHECK/g) ?? []).length }] as const;
        })
    );
    return Object.fromEntries(described);
}

const definitions = (sql: Sql) => sql.exec(`SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND ${userTables} ORDER BY name`);

const applied = (sql: Sql) => sql.exec('SELECT name FROM __drizzle_migrations ORDER BY id');

test('the baseline migration adopts a database from the previous bootstrap without changing its rows or schema', async () => {
    const before = deploy(legacy);
    await ((await coordinator(before, 'upgrade')) as unknown as { booted(): Promise<void> }).booted();
    const seeded = (await storage(before, 'Coordinator', 'upgrade')) as Sql;
    const token = 'signed-in-before-the-upgrade';
    await seeded.exec(
        `INSERT INTO sessions (id, created_at, expires_at) VALUES (X'${createHash('sha256').update(token).digest('hex')}', 1, ${Date.now() + 60_000})`
    );
    await seeded.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    await seeded.exec("INSERT INTO deliveries (id, received_at) VALUES ('d-1', 1)");
    await seeded.exec("INSERT INTO labels (repo_id, label, failures) VALUES (7, 'small', 2)");
    await seeded.exec(
        "INSERT INTO launches (name, repo_id, label, runner_id, profile, launched_at, pickup_by, stop_by, stopped_at) VALUES ('runner-1', 7, 'small', 3, 'standard-1', 1, 2, 3, 4)"
    );
    const bootstrapped = await definitions(seeded);
    expect(bootstrapped).toHaveLength(18);
    await before.dispose();

    const after = deploy(current);
    const upgradedOwner = await coordinator(after, 'upgrade');
    expect(await upgradedOwner.session(token)).toBe(true);
    await (await coordinator(after, 'fresh')).issueSetupCode();
    const upgraded = (await storage(after, 'Coordinator', 'upgrade')) as Sql;
    const fresh = (await storage(after, 'Coordinator', 'fresh')) as Sql;

    expect(await upgraded.exec('SELECT repo_id, full_name FROM repositories')).toEqual([{ repo_id: 7, full_name: 'acme/widgets' }]);
    expect(await upgraded.exec('SELECT id FROM deliveries')).toEqual([{ id: 'd-1' }]);
    expect(await upgraded.exec('SELECT failures FROM labels')).toEqual([{ failures: 2 }]);
    expect(await upgraded.exec('SELECT name, runner_id FROM launches')).toEqual([{ name: 'runner-1', runner_id: 3 }]);
    expect(await definitions(upgraded)).toEqual(bootstrapped);
    expect(await shape(upgraded)).toEqual(await shape(fresh));
    expect(Object.keys(await shape(fresh))).toHaveLength(13);
    expect(await applied(fresh)).toHaveLength(1);
    expect(await applied(upgraded)).toEqual(await applied(fresh));
    await after.dispose();
});

test('every column of a migrated database keeps the nullability and primary key the schema declares', async () => {
    const runtime = deploy(current);
    await (await coordinator(runtime, 'columns')).issueSetupCode();
    const sql = (await storage(runtime, 'Coordinator', 'columns')) as Sql;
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
    const tables = (await sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND ${userTables}`)) as { name: string }[];
    const migrated = await Promise.all(
        tables.map(async ({ name }) => {
            const columns = (await sql.exec(`SELECT name, "notnull", pk FROM pragma_table_info('${name}')`)) as {
                name: string;
                notnull: number;
                pk: number;
            }[];
            return columns.map((column) => ({ column: `${name}.${column.name}`, notNull: column.notnull === 1, primary: column.pk > 0 }));
        })
    );
    const byColumn = (a: { column: string }, b: { column: string }) => a.column.localeCompare(b.column);

    expect(migrated.flat().sort(byColumn)).toEqual(declared.sort(byColumn));
    await runtime.dispose();
});

test('uninstall and RESET_OWNER work on a migrated database', async () => {
    const runtime = deploy(current, { RESET_OWNER: 'true', CF_VERSION_METADATA: { id: 'reset' } });
    const owner = await coordinator(runtime, 'upgrade');
    expect((await owner.issueSetupCode()).claimed).toBe(false);
    const sql = (await storage(runtime, 'Coordinator', 'upgrade')) as Sql;
    expect(await sql.exec('SELECT version FROM reset_versions')).toEqual([{ version: 'reset' }]);
    const migrated = await shape(sql);

    await owner.uninstall();

    expect(await shape(sql)).toEqual(migrated);
    expect(await applied(sql)).toHaveLength(1);
    expect(await sql.exec('SELECT 1 FROM repositories')).toEqual([]);
    expect((await owner.issueSetupCode()).code).not.toBeNull();
});
