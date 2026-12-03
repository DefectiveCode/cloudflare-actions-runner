import { afterAll, beforeAll, expect, test } from 'bun:test';
import { generateDrizzleJson } from 'drizzle-kit/payload/sqlite';
import type { DurableObjectStorageHandle, Miniflare } from 'miniflare';
import * as authSchema from '../app/server/auth-schema';
import * as schema from '../app/server/schema';
import { bundle, coordinator, start, storage } from './runtime';

let runtime: Miniflare;

beforeAll(async () => {
    runtime = start(await bundle('tests/fixture.ts'), {
        bindings: { CF_VERSION_METADATA: { id: 'reset' }, RESET_OWNER: 'true' },
        durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
    });
});

afterAll(() => runtime.dispose());

async function migrated(name: string) {
    const owner = await coordinator(runtime, name);
    await owner.issueSetupCode();
    return { owner, sql: await storage(runtime, 'Coordinator', name) };
}

const userTables = "name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__*'";

const definitions = (sql: DurableObjectStorageHandle) =>
    sql.exec<{ type: string; name: string; sql: string }>(
        `SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND ${userTables} ORDER BY name`
    );

type Entity = {
    entityType: string;
    table?: string;
    name: string;
    type?: string;
    notNull?: boolean;
    default?: string | null;
    columns?: (string | { value: string })[];
    value?: string;
    isUnique?: boolean;
    tableTo?: string;
    columnsTo?: string[];
    onDelete?: string;
    onUpdate?: string;
};

async function committedDdl() {
    const latest = [...new Bun.Glob('drizzle/*/snapshot.json').scanSync('.')].sort().at(-1)!;
    return (JSON.parse(await Bun.file(latest).text()) as { ddl: Entity[] }).ddl;
}

const byEntity = (entities: Entity[]) => {
    const key = ({ entityType, table, name }: Entity) => `${entityType}:${table}:${name}`;
    return [...entities].sort((a, b) => key(a).localeCompare(key(b)));
};

test('the latest committed snapshot is exactly what drizzle-kit builds from the schema', async () => {
    const built = await generateDrizzleJson({ ...schema, ...authSchema });

    expect(byEntity(await committedDdl())).toEqual(byEntity(built.ddl as Entity[]));
});

test('a migrated database has the columns, keys and checks of the committed snapshot', async () => {
    const { sql } = await migrated('columns');
    const tables = (await definitions(sql)).filter(({ type }) => type === 'table');
    const columns = await Promise.all(
        tables.map(async ({ name }) => {
            const rows = await sql.exec<{ name: string; type: string; notnull: number; dflt_value: string | null; pk: number }>(
                `SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${name}')`
            );
            return rows.map((row) => ({
                column: `${name}.${row.name}`,
                type: row.type.toLowerCase(),
                notNull: row.notnull === 1,
                default: row.dflt_value,
                key: row.pk,
            }));
        })
    );
    const checks = tables.flatMap(({ name, sql: ddl }) =>
        (ddl.match(/CHECK\s*\((?:[^()]|\([^()]*\))*\)/gi) ?? []).map((check) => `${name}:${check.replace(/\s/g, '')}`)
    );
    const committed = await committedDdl();
    const of = (entityType: string) => committed.filter((entity) => entity.entityType === entityType);
    const declared = of('columns').map(({ table, name, type, notNull, default: fallback }) => ({
        column: `${table}.${name}`,
        type,
        notNull,
        default: typeof fallback === 'string' ? fallback.replace(/^\((.*)\)$/, '$1') : fallback,
        key:
            (of('pks')
                .find((key) => key.table === table)
                ?.columns!.indexOf(name!) ?? -1) + 1,
    }));
    const byColumn = (a: { column: string }, b: { column: string }) => a.column.localeCompare(b.column);

    expect<unknown>(columns.flat().sort(byColumn)).toEqual(declared.sort(byColumn));
    expect(checks.sort()).toEqual(
        of('checks')
            .map(({ table, value }) => `${table}:CHECK(${value!.replace(/\s/g, '')})`)
            .sort()
    );
});

const sorted = (rows: object[]) => rows.map((row) => JSON.stringify(row)).sort();

test('a migrated database has the indexes, unique constraints and foreign keys of the committed snapshot', async () => {
    const { sql } = await migrated('constraints');
    const tables = (await definitions(sql)).filter(({ type }) => type === 'table').map(({ name }) => name);
    const indexed = await Promise.all(
        tables.map(async (table) => {
            const indexes = await sql.exec<{ name: string; unique: number; origin: string }>(
                `SELECT name, "unique", origin FROM pragma_index_list('${table}') WHERE origin <> 'pk'`
            );
            return Promise.all(
                indexes.map(async ({ name, unique, origin }) => {
                    const columns = await sql.exec<{ name: string }>(`SELECT name FROM pragma_index_info('${name}') ORDER BY seqno`);
                    return { table, name, unique: unique === 1, origin, columns: columns.map((column) => column.name) };
                })
            );
        })
    );
    const foreign = await Promise.all(
        tables.map(async (table) => {
            const rows = await sql.exec<{ id: number; table: string; from: string; to: string; on_update: string; on_delete: string }>(
                `SELECT id, "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list('${table}') ORDER BY id, seq`
            );
            return Object.values(Object.groupBy(rows, ({ id }) => id)).map((key) => ({
                table,
                columns: key!.map(({ from }) => from),
                tableTo: key![0].table,
                columnsTo: key!.map(({ to }) => to),
                onUpdate: key![0].on_update,
                onDelete: key![0].on_delete,
            }));
        })
    );
    const committed = await committedDdl();
    const of = (entityType: string) => committed.filter((entity) => entity.entityType === entityType);

    expect(
        sorted(indexed.flat().flatMap(({ table, name, unique, origin, columns }) => (origin === 'c' ? [{ table, name, unique, columns }] : [])))
    ).toEqual(
        sorted(
            of('indexes').map(({ table, name, isUnique, columns }) => ({
                table,
                name,
                unique: isUnique,
                columns: columns!.map((column) => (column as { value: string }).value),
            }))
        )
    );
    expect(sorted(indexed.flat().flatMap(({ table, origin, columns }) => (origin === 'u' ? [{ table, columns }] : [])))).toEqual(
        sorted(of('uniques').map(({ table, columns }) => ({ table, columns })))
    );
    expect(sorted(foreign.flat())).toEqual(
        sorted(
            of('fks').map(({ table, columns, tableTo, columnsTo, onUpdate, onDelete }) => ({
                table,
                columns,
                tableTo,
                columnsTo,
                onUpdate,
                onDelete,
            }))
        )
    );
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
