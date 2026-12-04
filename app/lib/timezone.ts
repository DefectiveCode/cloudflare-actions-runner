import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { requireMember } from './auth';
import { timezoneSchema } from './dates';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

export const saveTimezone = createServerFn({ method: 'POST' })
    .middleware([requireMember])
    .validator(timezoneSchema)
    .handler(async ({ data, context }) => await installation(env as unknown as Env).saveTimezone(context.member.id, data.timezone, data.detected));
