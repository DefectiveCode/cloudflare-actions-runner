import { onlineManager, type QueryClient, type QueryKey } from '@tanstack/react-query';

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

export const retryWhileUpdating = (_: number, error: Error) => typeof document !== 'undefined' && isUpdating(error) && withinUpdateWindow(Date.now());

export const retryable =
    <Context extends { client: QueryClient; queryKey: QueryKey }, Result>(queryFn: (context: Context) => Result) =>
    (context: Context) => {
        const failure = context.client.getQueryState(context.queryKey)?.fetchFailureReason;
        if (failure && isUpdating(failure) && !withinUpdateWindow(Date.now())) throw failure;
        return queryFn(context);
    };

export const updatingRetry = { retry: retryWhileUpdating, retryDelay: updatingRetryMs };

export const trackUpdating = (client: QueryClient) =>
    client.getQueryCache().subscribe((event) => {
        const { query, type } = event;
        if (event.type === 'updated' && event.action.type === 'failed' && isUpdating(event.action.error)) {
            failing.add(query.queryHash);
            return;
        }
        const removed = type === 'removed';
        if ((removed || query.state.fetchStatus === 'idle') && failing.delete(query.queryHash) && (removed || !isUpdating(query.state.error))) {
            endIncident();
        }
    });

export async function recover(
    client: QueryClient,
    router: { invalidate: (options: { filter: (match: { status: string }) => boolean }) => Promise<void> }
) {
    const maySend = () => onlineManager.isOnline() && withinUpdateWindow(Date.now());
    if (!maySend()) return false;
    const retried = await client.refetchQueries({ predicate: ({ state }) => isUpdating(state.error) }, { throwOnError: true }).then(
        () => true,
        () => false
    );
    if (!retried || !maySend()) return false;
    await router.invalidate({ filter: (match) => match.status === 'error' });
    return true;
}
