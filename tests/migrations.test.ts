import { afterAll, beforeAll, expect, test } from 'bun:test';
import { generateDrizzleJson, pushSchema } from 'drizzle-kit/payload/sqlite';
import type { DurableObjectStorageHandle, Miniflare } from 'miniflare';
import * as authSchema from '../app/server/auth-schema';
import * as schema from '../app/server/schema';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        bindings: { CF_VERSION_METADATA: { id: 'reset' }, RESET_OWNER: 'true' },
        durableObjects: { CONTROLLER: { className: 'Controller', useSQLite: true } },
    });
});

afterAll(() => runtime.dispose());

async function migrated(name: string) {
    const owner = await coordinator(runtime, name);
    await owner.issueSetupCode();
    return { owner, sql: await storage(runtime, 'Controller', name) };
}

const userTables = "name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__*'";

const definitions = (sql: DurableObjectStorageHandle) =>
    sql.exec<{ type: string; name: string; sql: string }>(
        `SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND ${userTables} ORDER BY name`
    );

async function committedDdl() {
    const latest = [...new Bun.Glob('drizzle/*/snapshot.json').scanSync('.')].sort().at(-1)!;
    return (JSON.parse(await Bun.file(latest).text()) as { ddl: Entity[] }).ddl;
}

type Entity = { entityType: string; table?: string; name: string };

const byEntity = (entities: Entity[]) => {
    const key = ({ entityType, table, name }: Entity) => `${entityType}:${table}:${name}`;
    return [...entities].sort((a, b) => key(a).localeCompare(key(b)));
};

test('the latest committed snapshot is exactly what drizzle-kit builds from the schema', async () => {
    const built = await generateDrizzleJson({ ...schema, ...authSchema });

    expect(byEntity(await committedDdl())).toEqual(byEntity(built.ddl as Entity[]));
});

test('drizzle-kit finds only the full-text search objects it cannot model beyond the schema', async () => {
    const { sql } = await migrated('drift');
    const readOnly = {
        query: async <T>(query: string, parameters: unknown[] = []) => {
            const rows = await sql.exec(query, ...(parameters as never[]));
            return rows.filter((row) => !Object.values(row).includes('__miniflare_do_name')) as T[];
        },
        run: async () => {
            throw new Error('The drift check must not write');
        },
        batch: async () => {
            throw new Error('The drift check must not write');
        },
    };

    const { sqlStatements } = await pushSchema({ ...schema, ...authSchema }, readOnly as never);

    expect(sqlStatements).toEqual(['DROP TABLE `job_search`;', 'DROP VIEW `job_search_rows`;']);
});

test('no migrated primary key accepts NULL', async () => {
    const { sql } = await migrated('keys');
    const nullable = await sql.exec(
        `SELECT tables.name AS "table", columns.name AS "column"
        FROM sqlite_master AS tables, pragma_index_list(tables.name) AS indexes, pragma_index_info(indexes.name) AS keys,
            pragma_table_info(tables.name) AS columns
        WHERE tables.type = 'table' AND tables.name NOT GLOB '_cf*' AND indexes.origin = 'pk' AND columns.name = keys.name AND columns."notnull" = 0`
    );

    expect(nullable).toEqual([]);
});

test('uninstall deletes the data and migrates again', async () => {
    const { owner, sql } = await migrated('uninstall');
    expect(await sql.exec('SELECT version FROM reset_versions')).toEqual([{ version: 'reset' }]);
    await sql.exec("INSERT INTO repositories (repo_id, full_name) VALUES (7, 'acme/widgets')");
    const before = await definitions(sql);
    const history = () => sql.exec('SELECT name, hash FROM __drizzle_migrations ORDER BY id');
    const applied = await history();
    expect(applied.length).toBeGreaterThan(0);

    await owner.uninstall();

    expect(await definitions(sql)).toEqual(before);
    expect(await history()).toEqual(applied);
    expect(await sql.exec('SELECT 1 FROM repositories')).toEqual([]);
    expect((await owner.issueSetupCode()).code).not.toBeNull();
});
