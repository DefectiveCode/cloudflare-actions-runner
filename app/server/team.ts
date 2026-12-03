import { and, count, eq, gt, sql } from 'drizzle-orm';
import type { Invite, Role, Team, TeamRefusal } from '../lib/team';
import type { Database } from './auth';
import { account, invite, session, user } from './auth-schema';

const seenIntervalMs = 60 * 1000;

const githubAccount = and(eq(account.userId, user.id), eq(account.providerId, 'github'));

export const isClaimed = (db: Database) => db.select({ id: user.id }).from(user).limit(1).all().length > 0;

export function describeMember(db: Database, userId: string, lastSeenAt: Date | null | undefined) {
    if (!lastSeenAt || lastSeenAt.getTime() < Date.now() - seenIntervalMs) {
        db.update(user).set({ lastSeenAt: new Date() }).where(eq(user.id, userId)).run();
    }
    const providers = db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId)).all();
    const signsInWith = (id: string) => providers.some(({ providerId }) => providerId === id);
    return { github: signsInWith('github'), password: signsInWith('credential') };
}

export function readTeam(db: Database): Team {
    const members = db
        .select({
            id: user.id,
            name: user.name,
            email: user.email,
            image: user.image,
            role: user.role,
            lastSeenAt: user.lastSeenAt,
            githubId: account.accountId,
        })
        .from(user)
        .leftJoin(account, githubAccount)
        .orderBy(user.createdAt)
        .all();
    const invites = db
        .select({ githubId: invite.githubId, login: invite.login, image: invite.image, role: invite.role })
        .from(invite)
        .orderBy(sql`lower(${invite.login})`)
        .all();
    return {
        members: members.map(({ githubId, email, lastSeenAt, ...member }) => ({
            ...member,
            github: githubId !== null,
            email: email.endsWith('@github.invalid') ? null : email,
            lastSeenAt: lastSeenAt?.toISOString() ?? null,
        })),
        invites,
    };
}

export const isAdminSession = (db: Database, sessionId: string) =>
    db
        .select({ id: session.id })
        .from(session)
        .innerJoin(user, eq(user.id, session.userId))
        .where(and(eq(session.id, sessionId), gt(session.expiresAt, new Date()), eq(user.role, 'admin')))
        .all().length > 0;

export function saveInvite(db: Database, invited: Invite): TeamRefusal | null {
    const member = db
        .select({ id: account.id })
        .from(account)
        .where(and(eq(account.providerId, 'github'), eq(account.accountId, invited.githubId)))
        .all();
    if (member.length) return 'already_member';
    db.insert(invite).values(invited).onConflictDoUpdate({ target: invite.githubId, set: invited }).run();
    return null;
}

export function cancelInvite(db: Database, githubId: string) {
    db.delete(invite).where(eq(invite.githubId, githubId)).run();
}

function memberRefusal(db: Database, userId: string, keepsAdmin: boolean): TeamRefusal | null {
    const [target] = db.select({ role: user.role }).from(user).where(eq(user.id, userId)).all();
    if (!target) return 'missing';
    if (keepsAdmin || target.role !== 'admin') return null;
    const [{ admins }] = db.select({ admins: count() }).from(user).where(eq(user.role, 'admin')).all();
    return admins > 1 ? null : 'last_admin';
}

export function changeRole(db: Database, userId: string, role: Role): TeamRefusal | null {
    return db.transaction(() => {
        const refusal = memberRefusal(db, userId, role === 'admin');
        if (!refusal) db.update(user).set({ role }).where(eq(user.id, userId)).run();
        return refusal;
    });
}

export function removeMember(db: Database, userId: string): TeamRefusal | null {
    return db.transaction(() => {
        const refusal = memberRefusal(db, userId, false);
        if (!refusal) db.delete(user).where(eq(user.id, userId)).run();
        return refusal;
    });
}
