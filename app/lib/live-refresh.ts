import type { QueryClient, QueryFilters } from '@tanstack/react-query';
import { changedMessage, type RunSignal } from './session';

export const snapshotKey = ['snapshot'];
export const searchKey = ['search'];
export const historyKey = ['history'];
export const limitsKey = ['limits'];
export const boardKey = ['board'];
export const runRecordsKey = ['run-records'];
export const runGraphKey = ['run-graph'];
export const runWorkflowsKey = ['run-workflows'];
export const runSignalKey = (repoId: number, runId: number) => ['run-signal', repoId, runId];

export async function refetchLatest(client: QueryClient, filters: QueryFilters) {
    const busy = client.isFetching(filters) > 0;
    await client.invalidateQueries(filters, { cancelRefetch: false });
    if (busy) await client.invalidateQueries(filters, { cancelRefetch: false });
}

const refreshKeys = (client: QueryClient, keys: string[][]) => Promise.all(keys.map((queryKey) => refetchLatest(client, { queryKey })));

function refreshRun(client: QueryClient, { repoId, runId, at }: RunSignal) {
    client.setQueryData(runSignalKey(repoId, runId), at);
    return Promise.all([
        refetchLatest(client, { queryKey: [...runGraphKey, repoId, runId], exact: true }),
        refetchLatest(client, {
            queryKey: runWorkflowsKey,
            predicate: ({ queryKey, state }) =>
                queryKey[1] === repoId && Boolean((state.data as { runId: number }[] | undefined)?.some((workflow) => workflow.runId === runId)),
        }),
    ]);
}

export const onLiveMessage = (client: QueryClient, data: string) =>
    data === changedMessage ? refreshKeys(client, [snapshotKey, searchKey, boardKey, historyKey]) : refreshRun(client, JSON.parse(data));

export async function refreshProfile(client: QueryClient, router: { invalidate: () => Promise<void> }) {
    await client.invalidateQueries();
    await router.invalidate();
}

export const onLiveOpen = (client: QueryClient) =>
    refreshKeys(client, [snapshotKey, searchKey, boardKey, historyKey, runRecordsKey, runGraphKey, runWorkflowsKey]);
