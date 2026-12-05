import type { QueryClient, QueryFilters } from '@tanstack/react-query';
import { refetchLatest, type LivePolicy } from './client';
import { liveKeys } from './keys';
import type { LiveKey } from './protocol';

const runRefetchMs = 1000;

type RunKey = ReturnType<typeof liveKeys.runSignal>;

const runGraph = ([, repoId, runId]: RunKey) => ({ queryKey: liveKeys.runGraphFor(repoId, runId), exact: true });

const runWorkflows = ([, repoId, runId]: RunKey) =>
    ({
        queryKey: liveKeys.runWorkflows,
        exact: false,
        predicate: ({ queryKey, state }) =>
            queryKey[1] === repoId && Boolean((state.data as { runId: number }[] | undefined)?.some((workflow) => workflow.runId === runId)),
    }) satisfies QueryFilters;

const watchesRun = (client: QueryClient, key: LiveKey) =>
    [runGraph, runWorkflows].some((filters) => client.getQueryCache().find(filters(key as RunKey)));

function refreshRun(client: QueryClient, key: LiveKey, at: number) {
    const [, repoId, runId] = key as RunKey;
    client.setQueryData(liveKeys.runSignal(repoId, runId), at);
    return Promise.all([runGraph, runWorkflows].map((filters) => refetchLatest(client, filters(key as RunKey))));
}

function restampRuns(client: QueryClient, at: number) {
    for (const { queryKey } of client.getQueryCache().findAll({ queryKey: liveKeys.runGraph })) {
        const [, repoId, runId] = queryKey as [string, number, number];
        client.setQueryData(liveKeys.runSignal(repoId, runId), at);
    }
}

export const livePolicy: LivePolicy = {
    keys: Object.values(liveKeys).filter(
        (key): key is Exclude<typeof key, Function> => typeof key !== 'function' && key !== liveKeys.session && key !== liveKeys.runSignals
    ),
    stamps: { [liveKeys.runSignals[0]]: { minIntervalMs: runRefetchMs, watched: watchesRun, apply: refreshRun, restamp: restampRuns } },
};
