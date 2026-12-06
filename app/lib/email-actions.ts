import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { getRequestUrl, setResponseStatus } from '@tanstack/react-start/server';
import { z } from 'zod';
import { adminOnlyMessage, forbid, requireAdmin, requireMember } from './auth';
import { isTimeZone } from './dates';
import type { EmailSettings, SendFailure } from './email';
import { liveKeys } from './live/keys';
import { coordinator } from './snapshot';
import { updatingRetry } from './updating';

const address = z.string().trim().pipe(z.email('Enter an email address.'));

export const addressSchema = z.object({ address });

const domainMessage = 'Enter a domain, such as runners.example.com.';

const isIpAddress = (host: string) => [z.ipv4(), z.ipv6()].some((format) => format.safeParse(host).success);

const domain = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.hostname(domainMessage).refine((host) => host.includes('.') && !host.endsWith('.') && !isIpAddress(host), domainMessage));

export const senderSchema = z.object({ domain, timeZone: z.string().refine(isTimeZone, 'Unknown time zone.') });

const subscriptionsSchema = z.object({ weekly: z.boolean(), daily: z.boolean(), upgrade: z.boolean() });

function accept(refusal: string | null): void {
    if (!refusal) return;
    setResponseStatus(409);
    throw new Error(refusal);
}

export const getEmailSettings = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async ({ context }): Promise<EmailSettings> => await coordinator().emailSettings(context.member.id));

export const emailSettingsQuery = () => queryOptions({ queryKey: liveKeys.emailSettings, queryFn: () => getEmailSettings(), ...updatingRetry });

export const saveReportAddress = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .validator(addressSchema)
    .handler(async ({ data, context }) => accept(await coordinator().saveReportAddress(context.member.id, data.address, getRequestUrl().origin)));

export const resendReportConfirmation = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .handler(async ({ context }) => accept(await coordinator().resendReportConfirmation(context.member.id, getRequestUrl().origin)));

export const saveReportSubscriptions = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .validator(subscriptionsSchema)
    .handler(async ({ data, context }) => await coordinator().saveReportSubscriptions(context.member.id, data));

export const saveEmailSender = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(senderSchema)
    .handler(async ({ data, context }) => {
        if (await coordinator().saveEmailSender(context.member.sessionId, data.domain, data.timeZone)) forbid(adminOnlyMessage);
    });

export const sendTestEmail = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .handler(async ({ context }) => accept(await coordinator().sendTestEmail(context.member.sessionId, context.member.id, getRequestUrl().origin)));

export const getEmailFailures = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<SendFailure[]> => await coordinator().emailFailures());

export const emailFailuresQuery = () => queryOptions({ queryKey: liveKeys.emailFailures, queryFn: () => getEmailFailures(), ...updatingRetry });
