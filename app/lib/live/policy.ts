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
    keys: [liveKeys.snapshot, liveKeys.search, liveKeys.board, liveKeys.history, liveKeys.runRecords, liveKeys.runGraph, liveKeys.runWorkflows],
    stamps: { [liveKeys.runSignals[0]]: { minIntervalMs: runRefetchMs, apply: refreshRun, restamp: restampRuns } },
};
