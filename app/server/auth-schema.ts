import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { roles } from '../lib/team';

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

const time = (name: string) => integer(name, { mode: 'timestamp_ms' });

const createdAt = () => time('created_at').default(now).notNull();

const updatedAt = () =>
    time('updated_at')
        .default(now)
        .$onUpdate(() => new Date())
        .notNull();

export const user = sqliteTable(
    'user',
    {
        id: text().notNull(),
        name: text().notNull(),
        email: text().notNull(),
        emailVerified: integer('email_verified', { mode: 'boolean' }).default(false).notNull(),
        image: text(),
        contactEmail: text('contact_email'),
        timezone: text(),
        role: text({ enum: roles }).default('viewer').notNull(),
        autoAdmitted: integer('auto_admitted', { mode: 'boolean' }).default(false).notNull(),
        createdAt: createdAt(),
        updatedAt: updatedAt(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'user_pk' }), unique().on(table.email)]
);

const userId = () =>
    text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' });

export const session = sqliteTable(
    'session',
    {
        id: text().notNull(),
        token: text().notNull(),
        userId: userId(),
        expiresAt: time('expires_at').notNull(),
        ipAddress: text('ip_address'),
        userAgent: text('user_agent'),
        createdAt: createdAt(),
        updatedAt: updatedAt(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'session_pk' }), unique().on(table.token), index('session_user_id').on(table.userId)]
);

export const account = sqliteTable(
    'account',
    {
        id: text().notNull(),
        accountId: text('account_id').notNull(),
        providerId: text('provider_id').notNull(),
        userId: userId(),
        accessToken: text('access_token'),
        refreshToken: text('refresh_token'),
        idToken: text('id_token'),
        accessTokenExpiresAt: time('access_token_expires_at'),
        refreshTokenExpiresAt: time('refresh_token_expires_at'),
        scope: text(),
        password: text(),
        createdAt: createdAt(),
        updatedAt: updatedAt(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'account_pk' }), index('account_user_id').on(table.userId)]
);

export const verification = sqliteTable(
    'verification',
    {
        id: text().notNull(),
        identifier: text().notNull(),
        value: text().notNull(),
        expiresAt: time('expires_at').notNull(),
        createdAt: createdAt(),
        updatedAt: updatedAt(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'verification_pk' }), index('verification_identifier').on(table.identifier)]
);

export const rateLimit = sqliteTable(
    'rate_limit',
    {
        id: text().notNull(),
        key: text().notNull(),
        count: integer().notNull(),
        lastRequest: integer('last_request').notNull(),
    },
    (table) => [primaryKey({ columns: [table.id], name: 'rate_limit_pk' }), unique().on(table.key)]
);

export const invite = sqliteTable(
    'invite',
    {
        githubId: text('github_id').notNull(),
        login: text().notNull(),
        image: text(),
        role: text({ enum: roles }).notNull(),
        createdAt: createdAt(),
    },
    (table) => [primaryKey({ columns: [table.githubId], name: 'invite_pk' })]
);
