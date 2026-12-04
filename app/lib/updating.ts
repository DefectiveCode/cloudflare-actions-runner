import type { QueryClient } from '@tanstack/react-query';

export const updatingRetryMs = 2000;
export const updatingWindowMs = 3 * 60 * 1000;

const missingMethod = /^The RPC receiver does not implement the method "[\w$]+"\.$/;

const failing = new Set<string>();
let deadline: number | undefined;

export const isUpdating = (error: unknown) => error instanceof Error && missingMethod.test(error.message);

export function withinUpdateWindow(now: number) {
    deadline ??= now + updatingWindowMs;
    return now < deadline;
}

export function endIncident() {
    if (!failing.size) deadline = undefined;
}

export const retryWhileUpdating = (_: number, error: unknown) =>
    typeof document !== 'undefined' && isUpdating(error) && withinUpdateWindow(Date.now());

export const updatingRetry = { retry: retryWhileUpdating, retryDelay: updatingRetryMs };

export const trackUpdating = (client: QueryClient) =>
    client.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated') return;
        const { action, query } = event;
        if (action.type === 'failed' && isUpdating(action.error)) failing.add(query.queryHash);
        else if (action.type === 'success' && failing.delete(query.queryHash)) endIncident();
    });

export async function recover(client: QueryClient, router: { invalidate: () => Promise<void> }) {
    const failed = client.getQueryCache().findAll({ predicate: ({ state }) => isUpdating(state.error) });
    const retried = await Promise.allSettled(failed.map((query) => query.fetch()));
    if (retried.some(({ status }) => status === 'rejected')) return false;
    await router.invalidate();
    return true;
}
