import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { requireAdmin } from './auth';
import { liveKeys } from './live/keys';
import { fallbackRefetchMs } from './session';
import { coordinator } from './snapshot';
import type { SystemHealthData } from './system-health';

export const getSystemHealth = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<SystemHealthData> => await coordinator().systemHealth());

export const systemHealthQuery = () =>
    queryOptions({ queryKey: liveKeys.systemHealth, queryFn: () => getSystemHealth(), refetchInterval: fallbackRefetchMs });
