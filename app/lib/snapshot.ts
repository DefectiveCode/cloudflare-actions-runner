import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { requireOwner } from './auth';
import { limitsSchema } from './limits';
import { mockSnapshot } from './mock';
import { newInstallation, onboardingCookie, onboardingSchema } from './onboarding';
import { installation } from '../server/coordinator';
import type { Env } from '../server/runner';

const coordinator = () => installation(env as unknown as Env);

export const getSnapshot = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(async () => {
        const stored = onboardingSchema.safeParse(Object.fromEntries(new URLSearchParams(getCookie(onboardingCookie))));
        const { concurrent, unclaimed, lifetime, retries } = await coordinator().settings();
        return { ...mockSnapshot(stored.success ? stored.data : newInstallation), limits: { concurrent, unclaimed, lifetime, retries } };
    });

export const saveLimits = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(limitsSchema)
    .handler(({ data }) => coordinator().saveSettings(data));

export const snapshotQuery = () => queryOptions({ queryKey: ['snapshot'], queryFn: () => getSnapshot() });
