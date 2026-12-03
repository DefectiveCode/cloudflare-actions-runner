import { and, eq, gt } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Database } from './auth';
import { claims, setupCode } from './schema';

const claimLifetimeMs = 30 * 60 * 1000;

export const digest = (value: string) => createHash('sha256').update(value).digest();

const liveClaim = (token: string) => and(eq(claims.hash, digest(token)), gt(claims.expiresAt, Date.now()));

export const claimId = (db: Database, token: string) =>
    db.select().from(claims).where(liveClaim(token)).all().length ? digest(token).toString('hex') : null;

export const isLiveClaimId = (db: Database, id: string) =>
    db
        .select()
        .from(claims)
        .where(and(eq(claims.hash, Buffer.from(id, 'hex')), gt(claims.expiresAt, Date.now())))
        .all().length > 0;

export function startClaim(db: Database, code: string) {
    const [redeemed] = db
        .delete(setupCode)
        .where(and(eq(setupCode.hash, digest(code.toUpperCase())), gt(setupCode.expiresAt, Date.now())))
        .returning()
        .all();
    if (!redeemed) return null;
    const token = crypto.getRandomValues(new Uint8Array(32)).toHex();
    db.delete(claims).run();
    const expiresAt = Math.min(redeemed.expiresAt, Date.now() + claimLifetimeMs);
    db.insert(claims)
        .values({ hash: digest(token), expiresAt })
        .run();
    return { token, expiresAt };
}

export function takeClaim(db: Database, token: string) {
    if (!db.delete(claims).where(liveClaim(token)).returning().all().length) return false;
    db.delete(setupCode).run();
    return true;
}
