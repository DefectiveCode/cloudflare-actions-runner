import { Database } from 'bun:sqlite';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { bundle, coordinator, start, storage } from '../tests/runtime';

const script = await bundle('tests/fixture.ts');
const runtime = start(script, {
    bindings: { CF_VERSION_METADATA: { id: 'dump' } },
    durableObjects: { COORDINATOR: { className: 'Coordinator', useSQLite: true } },
    resourcePersistencePath: await mkdtemp(`${tmpdir()}/dump-`),
});
await (await coordinator(runtime)).issueSetupCode();
const durable = await storage(runtime);
const rows = (await durable.exec(
    "SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB '_cf*' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '__miniflare*' ORDER BY type DESC, name"
)) as { name: string; sql: string }[];
const db = new Database('spike/baseline/baseline.sqlite', { create: true });
for (const { sql } of rows) db.run(sql);
console.log(rows.length, 'objects');
await runtime.dispose();
