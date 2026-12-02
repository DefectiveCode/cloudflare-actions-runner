import { $ } from 'bun';

await $`rm -rf drizzle/2026* drizzle/migrations.js`;
await $`BASELINE=1 bunx drizzle-kit generate --name baseline`.quiet();
await Bun.sleep(2000);
await $`bunx drizzle-kit generate --name auth`.quiet();
const [file] = await Array.fromAsync(new Bun.Glob('drizzle/*_baseline/migration.sql').scan('.'));
const sql = (await Bun.file(file).text())
    .replaceAll('CREATE TABLE `', 'CREATE TABLE IF NOT EXISTS `')
    .replaceAll('CREATE INDEX `', 'CREATE INDEX IF NOT EXISTS `')
    .replaceAll('CREATE UNIQUE INDEX `', 'CREATE UNIQUE INDEX IF NOT EXISTS `')
    .replace('`id` text PRIMARY KEY,', '`id` text PRIMARY KEY NOT NULL,')
    .replace('`name` text PRIMARY KEY,', '`name` text PRIMARY KEY NOT NULL,');
await Bun.write(file, sql);
