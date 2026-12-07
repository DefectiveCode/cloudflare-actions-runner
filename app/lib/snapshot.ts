import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { createServerFn, createServerOnlyFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { defaultPeriod, periodSchema, type Board, type BoardQuery, type Period, type RunRecords, type Snapshot } from './activity';
import { adminOnlyMessage, forbid, requireAdmin, requireAppCreator, requireMember } from './auth';
import { liveKeys } from './live/keys';
import { appManifest, appSchema, registrationUrl, type AppAccess } from './github-app';
import { limitsSchema, type Limits } from './limits';
import type { RunnerOutput } from './runner-log';
import { updatingRetry } from './updating';
import { historySchema, searchSchema, type HistoryQuery, type HistoryRows, type SearchResults } from './search';
import { fallbackRefetchMs } from './session';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

export const coordinator = createServerOnlyFn(() => installation(env as unknown as Env));

export const getSnapshot = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(periodSchema)
    .handler(async ({ data, context }): Promise<Snapshot> => await coordinator().snapshot(data.days, context.member.timezone ?? 'UTC'));

export const search = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(searchSchema)
    .handler(async ({ data }): Promise<SearchResults> => await coordinator().search(data.query));

export const getHistory = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(historySchema)
    .handler(async ({ data, context }): Promise<HistoryRows> => await coordinator().history(data, context.member.timezone ?? 'UTC'));

export const historyQuery = (query: HistoryQuery) =>
    queryOptions({
        queryKey: [...liveKeys.history, query],
        queryFn: () => getHistory({ data: query }),
        ...updatingRetry,
        refetchInterval: fallbackRefetchMs,
    });

const boardSchema = z.object({
    show: z.enum(['all', 'running', 'pending']),
    group: z.enum(['pr', 'job']),
    page: z.number().int().positive(),
});

export const getBoard = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(boardSchema)
    .handler(async ({ data }): Promise<Board> => await coordinator().board(data));

export const boardQuery = (query: BoardQuery) =>
    queryOptions({
        queryKey: [...liveKeys.board, query],
        queryFn: () => getBoard({ data: query }),
        refetchInterval: fallbackRefetchMs,
        placeholderData: keepPreviousData,
    });

export const getLimits = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async (): Promise<Limits> => await coordinator().settings());

export const limitsQuery = () => queryOptions({ queryKey: liveKeys.limits, queryFn: () => getLimits() });

export const saveLimits = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(limitsSchema)
    .handler(async ({ data, context }) => {
        if (await coordinator().saveLimits(context.member.sessionId, data)) forbid(adminOnlyMessage);
    });

export const startManifest = createServerFn({ method: 'POST' })
    .middleware([requireAppCreator])
    .validator(appSchema)
    .handler(async ({ data, context }) => {
        const state = await coordinator().createState(context.stateOwner, 'register');
        if (!state) forbid(adminOnlyMessage);
        return {
            action: registrationUrl(data.organization, state),
            manifest: JSON.stringify(appManifest(getRequestUrl().origin, data.name)),
        };
    });

export const startInstallation = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .handler(async ({ context }): Promise<string> => (await coordinator().installationUrl(context.member.sessionId)) ?? forbid(adminOnlyMessage));

export const checkAppDeleted = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async (): Promise<boolean> => await coordinator().appDeleted());

export const getAppAccess = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async (): Promise<AppAccess | null> => await coordinator().appAccess());

export const appAccessQuery = () => queryOptions({ queryKey: liveKeys.appAccess, queryFn: () => getAppAccess() });

export const appDeletedQuery = (appSlug: string | null) =>
    queryOptions({ queryKey: [...liveKeys.appDeleted, appSlug], queryFn: () => checkAppDeleted() });

export const getRunnerOutput = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(z.object({ name: z.string().max(100) }))
    .handler(async ({ data }): Promise<RunnerOutput> => {
        const { log, exit } = await coordinator().runnerOutput(data.name);
        return { log, exit };
    });

export const runnerOutputQuery = (name: string) =>
    queryOptions({ queryKey: [...liveKeys.runnerOutput, name], queryFn: () => getRunnerOutput({ data: { name } }), ...updatingRetry });

export const snapshotQuery = (days: Period = defaultPeriod) =>
    queryOptions({ queryKey: [...liveKeys.snapshot, days], queryFn: () => getSnapshot({ data: { days } }), refetchInterval: fallbackRefetchMs });

export const searchQuery = (query: string) =>
    queryOptions({
        queryKey: [...liveKeys.search, query],
        queryFn: () => search({ data: { query } }),
        refetchInterval: fallbackRefetchMs,
        placeholderData: keepPreviousData,
    });

const runIdSchema = z.object({ repoId: z.number().int().positive(), runId: z.number().int().positive() });

export const getRunRecords = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .validator(runIdSchema)
    .handler(async ({ data }): Promise<RunRecords> => await coordinator().runRecords(data.repoId, data.runId));

export const runRecordsQuery = (repoId: number, runId: number) =>
    queryOptions({
        queryKey: liveKeys.runRecordsFor(repoId, runId),
        queryFn: () => getRunRecords({ data: { repoId, runId } }),
        refetchInterval: fallbackRefetchMs,
        placeholderData: keepPreviousData,
    });
