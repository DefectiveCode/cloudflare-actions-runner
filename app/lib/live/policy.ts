import type { QueryClient } from '@tanstack/react-query';
import { refetchLatest, type LivePolicy } from './client';
import { liveKeys } from './keys';
import type { LiveKey } from './protocol';

const runRefetchMs = 1000;

function refreshRun(client: QueryClient, [, repoId, runId]: LiveKey, at: number) {
    client.setQueryData([...liveKeys.runSignals, repoId, runId], at);
    return Promise.all([
        refetchLatest(client, { queryKey: [...liveKeys.runGraph, repoId, runId], exact: true }),
        refetchLatest(client, {
            queryKey: liveKeys.runWorkflows,
            predicate: ({ queryKey, state }) =>
                queryKey[1] === repoId && Boolean((state.data as { runId: number }[] | undefined)?.some((workflow) => workflow.runId === runId)),
        }),
    ]);
}

function restampRuns(client: QueryClient, at: number) {
    for (const { queryKey } of client.getQueryCache().findAll({ queryKey: liveKeys.runGraph })) {
        client.setQueryData([...liveKeys.runSignals, ...queryKey.slice(1)], at);
    }
}

export const livePolicy: LivePolicy = {
    keys: Object.values(liveKeys).filter(
        (key): key is Exclude<typeof key, Function> => typeof key !== 'function' && key !== liveKeys.session && key !== liveKeys.runSignals
    ),
    stamps: { [liveKeys.runSignals[0]]: { minIntervalMs: runRefetchMs, apply: refreshRun, restamp: restampRuns } },
};
