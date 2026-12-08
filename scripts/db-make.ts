import { Database } from 'bun:sqlite';
import { pushSchema } from 'drizzle-kit/payload/sqlite';
import * as authSchema from '../app/server/auth-schema';
import * as schema from '../app/server/schema';

const name = process.argv[2]?.replace(/[^a-z0-9_]/gi, '_');
if (!name) throw new Error('Usage: bun run db:make <migration_name>');

const ignored = new Set(['DROP TABLE `job_search`;', 'DROP VIEW `job_search_rows`;']);
const files = [...new Bun.Glob('drizzle/*.sql').scanSync('.')].sort();
const db = new Database(':memory:');
for (const file of files) {
    for (const statement of (await Bun.file(file).text()).split('--> statement-breakpoint')) {
        if (statement.trim()) db.exec(statement);
    }
}

const { sqlStatements } = await pushSchema({ ...schema, ...authSchema }, {
    query: async (sql: string, params: unknown[] = []) => db.query(sql).all(...(params as never[])),
    run: async () => {
        throw new Error('Read-only schema diff');
    },
    batch: async () => {
        throw new Error('Read-only schema diff');
    },
} as never);

const pending = sqlStatements.filter((statement) => !ignored.has(statement));
if (!pending.length) throw new Error('Schema matches existing migrations; nothing to generate.');

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const key = `${stamp}_${name}`;
await Bun.write(`drizzle/${key}.sql`, `${pending.join('\n--> statement-breakpoint\n')}\n`);

const keys = [...files.map((file) => file.replace(/^drizzle\/|\.sql$/g, '')), key].sort();
const imports = keys.map((entry, index) => `import m${String(index).padStart(4, '0')} from './${entry}.sql';`).join('\n');
const map = keys.map((entry, index) => `        '${entry}': m${String(index).padStart(4, '0')},`).join('\n');
await Bun.write('drizzle/migrations.js', `${imports}\n\nexport default {\n    migrations: {\n${map}\n    },\n};\n`);
console.log(`Wrote drizzle/${key}.sql`);
