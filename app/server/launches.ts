import { and, count, eq, isNull } from 'drizzle-orm';
import type { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { launches } from './schema';

export type NewLaunch = typeof launches.$inferInsert;

export class LaunchesRepository {
    constructor(protected db: DrizzleSqliteDODatabase<any>) {}

    live(repoId: number) {
        const [row] = this.db
            .select({ total: count() })
            .from(launches)
            .where(and(eq(launches.repoId, repoId), isNull(launches.stoppedAt)))
            .all();
        return row.total;
    }

    admit(launch: NewLaunch, limit: number) {
        if (this.live(launch.repoId) >= limit) return false;
        this.db.insert(launches).values(launch).run();
        return true;
    }

    names() {
        return this.db
            .select({ name: launches.name })
            .from(launches)
            .orderBy(launches.name)
            .all()
            .map(({ name }) => name);
    }
}
