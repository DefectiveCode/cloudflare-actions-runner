import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { getRequestUrl, setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { adminOnlyMessage, forbid, requireAdmin, requireMember } from './auth';
import { isTimeZone } from './dates';
import type { EmailLink, EmailSettings, SendFailure } from './email';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

const coordinator = () => installation(env as unknown as Env);

const address = z.string().trim().pipe(z.email('Enter an email address.'));

const addressSchema = z.object({ address });

const senderSchema = z.object({ from: address, timeZone: z.string().refine(isTimeZone, 'Unknown time zone.') });

const subscriptionsSchema = z.object({ weekly: z.boolean(), daily: z.boolean(), upgrade: z.boolean() });

const tokenSchema = z.object({ token: z.string().max(2000) });

const linkSchema = tokenSchema.extend({ purpose: z.enum(['verify', 'unsubscribe']) });

function accept(refusal: string | null): void {
    if (!refusal) return;
    setResponseStatus(409);
    throw new Error(refusal);
}

export const getEmailSettings = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async ({ context }): Promise<EmailSettings> => await coordinator().emailSettings(context.member.id));

export const emailSettingsQuery = () => queryOptions({ queryKey: ['email-settings'], queryFn: () => getEmailSettings() });

export const saveReportAddress = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .validator(addressSchema)
    .handler(async ({ data, context }) => accept(await coordinator().saveReportAddress(context.member.id, data.address, getRequestUrl().origin)));

export const saveReportSubscriptions = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .validator(subscriptionsSchema)
    .handler(async ({ data, context }) => await coordinator().saveReportSubscriptions(context.member.id, data));

export const saveEmailSender = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(senderSchema)
    .handler(async ({ data, context }) => {
        if (await coordinator().saveEmailSender(context.member.sessionId, data.from, data.timeZone)) forbid(adminOnlyMessage);
    });

export const sendTestEmail = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .handler(async ({ context }) => accept(await coordinator().sendTestEmail(context.member.sessionId, context.member.id, getRequestUrl().origin)));

export const getEmailLink = createServerFn({ method: 'GET' })
    .validator(linkSchema)
    .handler(async ({ data }): Promise<EmailLink | null> => await coordinator().emailLink(data.purpose, data.token));

export const confirmReportAddress = createServerFn({ method: 'POST' })
    .validator(tokenSchema)
    .handler(async ({ data }): Promise<boolean> => Boolean(await coordinator().confirmEmail(data.token)));

export const unsubscribeReports = createServerFn({ method: 'POST' })
    .validator(tokenSchema)
    .handler(async ({ data }): Promise<boolean> => await coordinator().unsubscribeEmail(data.token));

export const getEmailFailures = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<SendFailure[]> => await coordinator().emailFailures());

export const emailFailuresQuery = () => queryOptions({ queryKey: ['email-failures'], queryFn: () => getEmailFailures() });
