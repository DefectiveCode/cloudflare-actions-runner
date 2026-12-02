import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { getCookie, getRequestUrl } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { defaultPeriod, historyPeriod, periodSchema, type Period, type Snapshot } from './activity';
import { requireOwner } from './auth';
import { limitsKey, runRecordsKey, searchKey, snapshotKey } from './live-refresh';
import { appManifest, appSchema, registrationUrl } from './github-app';
import { limitsSchema, type Limits } from './limits';
import { searchSchema, type SearchResults } from './search';
import { fallbackRefetchMs, sessionCookie } from './session';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

const coordinator = () => installation(env as unknown as Env);

export const getSnapshot = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(periodSchema)
    .handler(async ({ data }): Promise<Snapshot> => await coordinator().snapshot(data.days));

export const search = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(searchSchema)
    .handler(async ({ data }): Promise<SearchResults> => await coordinator().search(data.query));

export const getLimits = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(async (): Promise<Limits> => await coordinator().settings());

export const limitsQuery = () => queryOptions({ queryKey: limitsKey, queryFn: () => getLimits() });

export const saveLimits = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(limitsSchema)
    .handler(({ data }) => coordinator().saveSettings(data));

export const startManifest = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(appSchema)
    .handler(async ({ data }) => {
        const state = await coordinator().createState(getCookie(sessionCookie)!, 'register');
        return {
            action: registrationUrl(data.organization, state),
            manifest: JSON.stringify(appManifest(getRequestUrl().origin, data.name)),
        };
    });

export const startInstallation = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .handler(async (): Promise<string> => await coordinator().installationUrl(getCookie(sessionCookie)!));

export const checkAppDeleted = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(async (): Promise<boolean> => await coordinator().appDeleted());

export const snapshotQuery = (days: Period = defaultPeriod) =>
    queryOptions({ queryKey: [...snapshotKey, days], queryFn: () => getSnapshot({ data: { days } }), refetchInterval: fallbackRefetchMs });

export const searchQuery = (query: string) =>
    queryOptions({ queryKey: [...searchKey, query], queryFn: () => search({ data: { query } }), refetchInterval: fallbackRefetchMs });

export const runRecordsQuery = () =>
    queryOptions({ queryKey: runRecordsKey, queryFn: () => getSnapshot({ data: { days: historyPeriod } }), refetchInterval: fallbackRefetchMs });
