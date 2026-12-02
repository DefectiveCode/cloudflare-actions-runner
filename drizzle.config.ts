import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    dialect: 'sqlite',
    driver: 'durable-sqlite',
    schema: process.env.BASELINE ? './app/server/schema.ts' : ['./app/server/schema.ts', './app/server/auth-schema.ts'],
    out: './drizzle',
});
