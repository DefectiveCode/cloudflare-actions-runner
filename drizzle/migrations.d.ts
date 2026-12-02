import type { migrate } from 'drizzle-orm/durable-sqlite/migrator';

declare const bundled: Parameters<typeof migrate>[1];
export default bundled;
