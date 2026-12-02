import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    dialect: 'sqlite',
    dbCredentials: { url: 'spike/baseline/baseline.sqlite' },
    out: './spike/pulled',
});
