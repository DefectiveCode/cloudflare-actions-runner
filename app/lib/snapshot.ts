import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { requireOwner } from './auth';
import { mockSnapshot } from './mock';
import { newInstallation, onboardingCookie, onboardingSchema } from './onboarding';

export const getSnapshot = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(() => {
        const stored = onboardingSchema.safeParse(Object.fromEntries(new URLSearchParams(getCookie(onboardingCookie))));
        return mockSnapshot(stored.success ? stored.data : newInstallation);
    });

export const snapshotQuery = () => queryOptions({ queryKey: ['snapshot'], queryFn: () => getSnapshot() });
