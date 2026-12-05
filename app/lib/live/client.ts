import type { QueryClient, QueryFilters } from '@tanstack/react-query';
import { throttle } from 'es-toolkit';
import { decodeInvalidation, sessionKey, type LiveKey } from './protocol';

type Router = { invalidate: () => Promise<void> };

const reconnectJitterMs = 2000;

type Stamp = {
    minIntervalMs: number;
    watched: (client: QueryClient, key: LiveKey) => boolean;
    apply: (client: QueryClient, key: LiveKey, at: number) => Promise<unknown>;
    restamp: (client: QueryClient, at: number) => void;
};

export type LivePolicy = Readonly<{
    keys: readonly LiveKey[];
    stamps?: Readonly<Record<string, Stamp>>;
}>;

export async function refetchLatest(client: QueryClient, filters: QueryFilters) {
    const busy = client.isFetching(filters) > 0;
    await client.invalidateQueries(filters, { cancelRefetch: false });
    if (busy) await client.invalidateQueries(filters, { cancelRefetch: false });
}

export async function refreshSession(client: QueryClient, router: Router) {
    await router.invalidate();
    await client.invalidateQueries();
}

export function createLiveRefresh(client: QueryClient, router: Router, { keys: liveKeys, stamps = {} }: LivePolicy) {
    const stamped = new Map<string, { at: number; run: ReturnType<typeof throttle<() => void>> }>();

    function stamp(key: LiveKey, at: number) {
        const { minIntervalMs, watched, apply } = stamps[key[0]];
        if (!watched(client, key)) return;
        const id = JSON.stringify(key);
        let entry = stamped.get(id);
        if (!entry) {
            const run = throttle(() => void apply(client, key, stamped.get(id)!.at), minIntervalMs);
            stamped.set(id, (entry = { at, run }));
        }
        entry.at = at;
        entry.run();
    }

    const refetch = (keys: readonly LiveKey[]) => Promise.all(keys.map((queryKey) => refetchLatest(client, { queryKey })));

    function everything(at?: number) {
        if (at) for (const { restamp } of Object.values(stamps)) restamp(client, at);
        return refetch(liveKeys);
    }

    let reconnecting: ReturnType<typeof setTimeout> | undefined;

    return {
        reopened() {
            clearTimeout(reconnecting);
            reconnecting = setTimeout(() => void router.invalidate().then(() => everything()), Math.random() * reconnectJitterMs);
        },
        dispose() {
            clearTimeout(reconnecting);
            for (const { run } of stamped.values()) run.cancel();
            stamped.clear();
        },
        async message(data: string) {
            const invalidation = decodeInvalidation(data);
            if (!invalidation) return everything();
            const { keys, at } = invalidation;
            if (keys.some(([head]) => head === sessionKey[0])) return refreshSession(client, router);
            if (keys.some((key) => !key.length)) return everything(at);
            for (const key of keys.filter(([head]) => head in stamps)) stamp(key, at);
            await refetch(keys.filter(([head]) => !(head in stamps)));
        },
    };
}
