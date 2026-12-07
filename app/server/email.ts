import { and, desc, eq, gt, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import { attempt, once } from 'es-toolkit';
import {
    defaultSubscriptions,
    emailPaths,
    oneClickBody,
    senderAddress,
    type EmailLink,
    type EmailSettings,
    type LinkPurpose,
    type ReportType,
    type SendFailure,
    type Subscriptions,
} from '../lib/email';
import { productName } from '../lib/brand';
import type { ProductRelease } from '../lib/product';
import { duePeriods, type DuePeriod } from '../lib/schedule';
import type { Database } from './auth';
import { user } from './auth-schema';
import type { Content } from './email-templates';
import { readReport } from './report';
import { app, emailRecipients, emailSends } from './schema';

const settingsKey = 'email';
const retries = 2;
const retryAfterMs = 15 * 60 * 1000;
const unsettledAfterMs = 5 * 60 * 1000;
const failureWindowMs = 14 * 24 * 60 * 60 * 1000;
const verifyLifetime = '24h';

type Stored = { domain: string; timeZone: string; enabledAt: number | null; introduced: boolean; origin?: string };

type Due = DuePeriod | { type: 'upgrade'; period: string; release: ProductRelease };

type Outcome = { refused: boolean; message: string } | null;

type Send = typeof emailSends.$inferInsert;

type Options = {
    storage: DurableObjectStorage;
    db: Database;
    binding: SendEmail;
    secret: () => string;
    within: <T>(call: PromiseLike<T>) => Promise<T>;
    upgrade: () => Promise<ProductRelease | null>;
    recorded: () => void;
};

const templates = () => import('./email-templates');

export function convertStoredSender(kv: SyncKvStorage) {
    const stored = kv.get<Stored & { from?: string }>(settingsKey);
    if (!stored?.from) return;
    const { from, ...settings } = stored;
    kv.put(settingsKey, { ...settings, domain: from.slice(from.lastIndexOf('@') + 1).toLowerCase() });
}

const singleLine = (value: string) => value.replace(/\s+/g, ' ').trim();

const explained: Record<string, string> = {
    E_SENDER_DOMAIN_NOT_AVAILABLE: "This domain isn't set up for sending in this Cloudflare account.",
};

const errorText = (error: Error & { code?: string }) => (error.code ? (explained[error.code] ?? `${error.code}: ${error.message}`) : error.message);

export class Mailer {
    constructor(protected options: Options) {}

    view(userId: string): EmailSettings {
        const settings = this.stored();
        const recipient = this.recipient(userId);
        const [{ suggested } = { suggested: null }] = this.options.db
            .select({ suggested: user.contactEmail })
            .from(user)
            .where(eq(user.id, userId))
            .all();
        const { weekly, daily, upgrade } = recipient ?? defaultSubscriptions;
        return {
            enabled: Boolean(settings?.enabledAt),
            domain: settings?.domain ?? null,
            timeZone: settings?.timeZone ?? null,
            address: recipient?.address ?? null,
            verified: Boolean(recipient?.verifiedAt),
            suggested,
            subscriptions: { weekly, daily, upgrade },
        };
    }

    lastSentAt(): string | null {
        const [{ sentAt } = { sentAt: null }] = this.options.db
            .select({ sentAt: sql<number | null>`max(${emailSends.claimedAt})` })
            .from(emailSends)
            .where(eq(emailSends.status, 'sent'))
            .all();
        return sentAt === null ? null : new Date(sentAt).toISOString();
    }

    saveSender(domain: string, timeZone: string) {
        const settings = this.stored();
        const enabledAt = settings?.domain === domain ? settings.enabledAt : null;
        this.store({ ...settings, introduced: settings?.introduced ?? false, domain, timeZone, enabledAt });
    }

    async saveAddress(userId: string, address: string, origin: string) {
        const previous = this.recipient(userId);
        const unchanged = previous?.address === address;
        const selection = unchanged ? previous.selection : crypto.randomUUID();
        const verifiedAt = unchanged ? previous.verifiedAt : null;
        this.options.db
            .insert(emailRecipients)
            .values({ userId, address, selection })
            .onConflictDoUpdate({ target: emailRecipients.userId, set: { address, selection, verifiedAt } })
            .run();
        return this.sendConfirmation(userId, origin);
    }

    async sendConfirmation(userId: string, origin: string) {
        const recipient = this.recipient(userId);
        const settings = this.stored();
        if (!recipient || recipient.verifiedAt || !settings?.enabledAt) return null;
        const { renderVerification } = await templates();
        const content = await renderVerification({ origin: this.origin(origin), url: await this.verifyUrl(recipient, origin) });
        const outcome = await this.post(settings.domain, recipient.address, content);
        return outcome && `The confirmation email could not be sent. ${outcome.message}`;
    }

    subscribe(userId: string, subscriptions: Subscriptions) {
        this.options.db.update(emailRecipients).set(subscriptions).where(eq(emailRecipients.userId, userId)).run();
    }

    async sendTest(userId: string, origin: string) {
        const settings = this.stored();
        if (!settings) return 'Save a sending domain first.';
        const recipient = this.recipient(userId);
        if (!recipient) return 'Save your own email for reports first. The test is sent to it.';
        const { renderTest } = await templates();
        const url = recipient.verifiedAt ? undefined : await this.verifyUrl(recipient, origin);
        const outcome = await this.post(settings.domain, recipient.address, await renderTest({ origin: this.origin(origin), url }));
        if (outcome) return `The test email was not sent. ${outcome.message}`;
        const current = this.stored();
        if (current?.domain !== settings.domain) return 'The sending domain changed while the test was sending. Send it again.';
        this.store({ ...current, enabledAt: current.enabledAt ?? Date.now(), introduced: true, origin });
        if (!current.introduced) {
            this.options.db.update(emailRecipients).set({ weekly: true }).where(eq(emailRecipients.userId, userId)).run();
        }
        return null;
    }

    async readLink(purpose: LinkPurpose, token: string): Promise<EmailLink | null> {
        const found = await this.linked(purpose, token);
        if (!found) return null;
        return purpose === 'verify' ? { address: found.recipient.address } : { type: found.type };
    }

    async confirm(token: string) {
        const found = await this.linked('verify', token);
        if (!found) return null;
        const { userId, address } = found.recipient;
        this.options.db.update(emailRecipients).set({ verifiedAt: Date.now() }).where(eq(emailRecipients.userId, userId)).run();
        return { userId, address };
    }

    async unsubscribe(token: string) {
        const found = await this.linked('unsubscribe', token);
        if (!found?.type) return null;
        this.options.db
            .update(emailRecipients)
            .set({ [found.type]: false })
            .where(eq(emailRecipients.userId, found.recipient.userId))
            .run();
        return found.recipient.userId;
    }

    protected async linked(purpose: LinkPurpose, token: string) {
        const payload = await jwtVerify(token, this.key(), { algorithms: ['HS256'], audience: purpose }).then(
            (verified) => verified.payload,
            () => null
        );
        const recipient = payload && this.recipient(payload.sub!);
        const bound = purpose === 'verify' ? 'selection' : 'address';
        if (!recipient || payload[bound] !== recipient[bound]) return null;
        return { recipient, type: payload.type as ReportType | undefined };
    }

    failures(now = Date.now()): SendFailure[] {
        return this.options.db
            .select({
                type: emailSends.type,
                period: emailSends.period,
                name: user.name,
                status: emailSends.status,
                attempts: emailSends.attempts,
                error: emailSends.error,
                claimedAt: emailSends.claimedAt,
            })
            .from(emailSends)
            .innerJoin(user, eq(user.id, emailSends.userId))
            .where(
                and(
                    gt(emailSends.claimedAt, now - failureWindowMs),
                    or(
                        inArray(emailSends.status, ['failed', 'unprepared']),
                        and(eq(emailSends.status, 'sending'), lt(emailSends.claimedAt, now - unsettledAfterMs))
                    )
                )
            )
            .orderBy(desc(emailSends.claimedAt))
            .all()
            .map(({ status, claimedAt, ...send }) => ({
                ...send,
                state: status === 'failed' || status === 'unprepared' ? status : 'unknown',
                at: new Date(claimedAt).toISOString(),
            }));
    }

    async deliver(now = Date.now()) {
        const settings = this.stored();
        if (!settings?.enabledAt) return;
        const release = await this.options.upgrade();
        const due: Due[] = [
            ...duePeriods(now, settings.timeZone, settings.enabledAt),
            ...(release ? [{ type: 'upgrade' as const, period: release.version, release }] : []),
        ];
        for (const period of due) await this.deliverPeriod(period, settings, now);
    }

    protected async deliverPeriod(due: Due, settings: Stored, now: number) {
        const read = once(() => attempt(() => readReport(this.options.storage.sql, due as DuePeriod, new Date(now).toISOString())));
        const report = () => {
            const [error, value] = read();
            if (error) throw error;
            return value!;
        };
        for (const { userId, address } of this.subscribers(due.type)) {
            if (this.options.storage.kv.get('uninstalling')) return;
            if (!this.claimable(due, userId, now)) continue;
            const prepared = await this.prepare(due, settings, userId, address, report).catch((error: Error) => error);
            if (prepared instanceof Error) {
                console.error(`The ${due.type} email could not be prepared`, prepared.message);
                this.record(due, userId, now, { status: 'unprepared', error: prepared.message, retryAt: now + retryAfterMs });
                continue;
            }
            if (!prepared) {
                this.record(due, userId, now, { status: 'skipped', error: null, retryAt: null });
                continue;
            }
            if (!this.deliverable(due, userId, address, settings.domain) || !this.claim(due, userId, now)) continue;
            const outcome = await this.post(settings.domain, address, prepared.content, prepared.unsubscribeUrl);
            if (outcome) console.error(`The ${due.type} email was not sent`, outcome.message);
            this.settle(
                due,
                userId,
                !outcome
                    ? { status: 'sent', error: null }
                    : outcome.refused
                      ? { status: 'failed', error: outcome.message, retryAt: now + retryAfterMs }
                      : { error: outcome.message }
            );
        }
    }

    protected deliverable(due: Due, userId: string, address: string, domain: string) {
        const settings = this.stored();
        if (this.options.storage.kv.get('uninstalling') || !settings?.enabledAt || settings.domain !== domain) return false;
        return this.subscribers(due.type, userId)[0]?.address === address;
    }

    protected async prepare(due: Due, settings: Stored, userId: string, address: string, report: () => ReturnType<typeof readReport>) {
        if (due.type === 'daily' && report().empty) return null;
        return this.compose(due, settings, userId, report, address);
    }

    protected async compose(due: Due, settings: Stored, userId: string, report: () => ReturnType<typeof readReport>, address: string) {
        const origin = this.origin(settings.origin!);
        const token = await new SignJWT({ type: due.type, address })
            .setProtectedHeader({ alg: 'HS256' })
            .setSubject(userId)
            .setAudience('unsubscribe')
            .sign(this.key());
        const unsubscribeUrl = `${origin}${emailPaths.unsubscribe}?token=${token}`;
        const { renderReport, renderUpgrade } = await templates();
        const content =
            due.type === 'upgrade'
                ? await renderUpgrade({ origin, release: due.release, unsubscribeUrl })
                : await renderReport({
                      origin,
                      unsubscribeUrl,
                      type: due.type,
                      window: due,
                      timeZone: settings.timeZone,
                      organization: this.organization(),
                      report: report(),
                  });
        return { content, unsubscribeUrl };
    }

    protected entry({ type, period }: Due, userId: string) {
        return and(eq(emailSends.type, type), eq(emailSends.period, period), eq(emailSends.userId, userId));
    }

    protected retryable(now: number) {
        return and(inArray(emailSends.status, ['failed', 'unprepared']), lte(emailSends.attempts, retries), lte(emailSends.retryAt, now))!;
    }

    protected claimable(due: Due, userId: string, now: number) {
        const [row] = this.options.db
            .select({ open: sql<number>`${this.retryable(now)}` })
            .from(emailSends)
            .where(this.entry(due, userId))
            .all();
        return !row || Boolean(row.open);
    }

    protected claim(due: Due, userId: string, now: number) {
        return (
            this.options.db
                .insert(emailSends)
                .values({ type: due.type, period: due.period, userId, status: 'sending', claimedAt: now })
                .onConflictDoUpdate({
                    target: [emailSends.type, emailSends.period, emailSends.userId],
                    set: { status: 'sending', claimedAt: now, attempts: sql`${emailSends.attempts} + 1`, retryAt: null, error: null },
                    setWhere: this.retryable(now),
                })
                .returning({ userId: emailSends.userId })
                .all().length > 0
        );
    }

    protected record({ type, period }: Due, userId: string, now: number, outcome: Pick<Send, 'status' | 'error' | 'retryAt'>) {
        const values = { ...outcome, claimedAt: now };
        this.options.db
            .insert(emailSends)
            .values({ type, period, userId, attempts: 0, ...values })
            .onConflictDoUpdate({
                target: [emailSends.type, emailSends.period, emailSends.userId],
                set: values,
                setWhere: this.retryable(now),
            })
            .run();
        this.options.recorded();
    }

    protected settle(due: Due, userId: string, values: Partial<typeof emailSends.$inferInsert>) {
        this.options.db.update(emailSends).set(values).where(this.entry(due, userId)).run();
        this.options.recorded();
    }

    protected subscribers(type: ReportType, userId?: string) {
        return this.options.db
            .select({ userId: emailRecipients.userId, address: emailRecipients.address })
            .from(emailRecipients)
            .innerJoin(user, eq(user.id, emailRecipients.userId))
            .where(
                and(
                    isNotNull(emailRecipients.verifiedAt),
                    eq(emailRecipients[type], true),
                    type === 'upgrade' ? eq(user.role, 'admin') : undefined,
                    userId ? eq(emailRecipients.userId, userId) : undefined
                )
            )
            .all();
    }

    protected async post(domain: string, to: string, { subject, html, text }: Content, unsubscribeUrl?: string): Promise<Outcome> {
        let refused = false;
        const sending = this.options.binding
            .send({
                from: { email: senderAddress(domain), name: productName },
                to,
                subject: singleLine(subject),
                html,
                text,
                headers: {
                    'Auto-Submitted': 'auto-generated',
                    ...(unsubscribeUrl && { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': oneClickBody }),
                },
            })
            .catch((error: Error) => {
                refused = true;
                throw error;
            });
        return this.options.within(sending).then(
            () => null,
            (error: Error) => ({ refused, message: errorText(error) })
        );
    }

    protected async verifyUrl({ userId, selection }: typeof emailRecipients.$inferSelect, origin: string) {
        const token = await new SignJWT({ selection })
            .setProtectedHeader({ alg: 'HS256' })
            .setSubject(userId)
            .setAudience('verify')
            .setExpirationTime(verifyLifetime)
            .sign(this.key());
        return `${this.origin(origin)}${emailPaths.verify}?token=${token}`;
    }

    protected key() {
        return new TextEncoder().encode(`email-links:${this.options.secret()}`);
    }

    protected origin(fallback: string) {
        return this.options.storage.kv.get<string>('origin') ?? fallback;
    }

    protected organization() {
        return this.options.db.select({ owner: app.owner }).from(app).all()[0]?.owner ?? '';
    }

    protected recipient(userId: string) {
        return this.options.db.select().from(emailRecipients).where(eq(emailRecipients.userId, userId)).all()[0];
    }

    protected stored() {
        return this.options.storage.kv.get<Stored>(settingsKey);
    }

    protected store(settings: Stored) {
        this.options.storage.kv.put(settingsKey, settings);
    }
}
