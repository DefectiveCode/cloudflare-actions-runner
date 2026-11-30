import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { defaultPeriod, periodSchema, type Period, type Snapshot } from './activity';
import { requireOwner } from './auth';
import { limitsSchema } from './limits';
import { searchSchema, type SearchResults } from './search';
import { installation } from '../server/coordinator';
import type { Env } from '../server/runner';

const coordinator = () => installation(env as unknown as Env);

export const getSnapshot = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(periodSchema)
    .handler(async ({ data }): Promise<Snapshot> => await coordinator().snapshot(data.days));

export const search = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(searchSchema)
    .handler(async ({ data }): Promise<SearchResults> => await coordinator().search(data.query));

export const saveLimits = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(limitsSchema)
    .handler(({ data }) => coordinator().saveSettings(data));

export const liveKey = ['live'];
export const snapshotKey = [...liveKey, 'snapshot'];

export const snapshotQuery = (days: Period = defaultPeriod) =>
    queryOptions({ queryKey: [...snapshotKey, days], queryFn: () => getSnapshot({ data: { days } }) });

export const searchQuery = (query: string) => queryOptions({ queryKey: [...liveKey, 'search', query], queryFn: () => search({ data: { query } }) });
