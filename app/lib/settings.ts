import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { requireOwner } from './auth';
import { limitsSchema, type Limits } from './limits';
import { installation } from '../server/coordinator';
import type { Env } from '../server/runner';

export const getLimits = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(async (): Promise<Limits> => installation(env as unknown as Env).settings());

export const saveLimits = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(limitsSchema)
    .handler(({ data }) => installation(env as unknown as Env).saveSettings(data));

export const limitsQuery = () => queryOptions({ queryKey: ['limits'], queryFn: () => getLimits() });
