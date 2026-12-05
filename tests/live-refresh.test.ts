import { expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createLiveRefresh } from '../app/lib/live/client';
import { liveKeys } from '../app/lib/live/keys';
import { livePolicy } from '../app/lib/live/policy';
import { encodeInvalidation } from '../app/lib/live/protocol';

async function page() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const started: string[] = [];
    const seen: number[] = [];
    let held: PromiseWithResolvers<void> | undefined;
    const observe = (name: string, queryKey: unknown[], data: object) =>
        new QueryObserver(client, {
            queryKey,
            queryFn: async () => {
                started.push(name);
                if (name === 'graph') seen.push(client.getQueryData<number>(liveKeys.runSignal(5, 42)) ?? 0);
                await held?.promise;
                return data;
            },
        }).subscribe(() => {});
    observe('graph', [...liveKeys.runGraph, 5, 42], {});
    observe('records', [...liveKeys.runRecords], {});
    observe('workflows', [...liveKeys.runWorkflows, 5, 42], [{ runId: 42 }, { runId: 43 }]);
    await Bun.sleep(5);
    started.length = 0;
    seen.length = 0;
    const live = createLiveRefresh(client, { invalidate: async () => {} }, livePolicy);
    const signal = async (runId: number, at: number, repoId = 5) => {
        await live.message(encodeInvalidation([liveKeys.runSignal(repoId, runId)], at));
        await Bun.sleep(20);
    };
    const count = (name: string) => started.filter((entry) => entry === name).length;
    return {
        client,
        live,
        signal,
        count,
        seen,
        hold: () => (held = Promise.withResolvers()),
        release: () => {
            held!.resolve();
            held = undefined;
        },
    };
}

test('signals for other runs and coordinator changes fetch nothing on the run page', async () => {
    const { client, live, signal, count } = await page();
    const changed = encodeInvalidation([liveKeys.snapshot, liveKeys.search, liveKeys.board, liveKeys.history], 1);
    await Promise.all([signal(99, 1), signal(42, 2, 6), live.message(changed)]);
    expect([count('graph'), count('records'), count('workflows')]).toEqual([0, 0, 0]);
    await signal(43, 3);
    expect([count('graph'), count('workflows')]).toEqual([0, 1]);
    await Bun.sleep(1100);
    await signal(42, 4);
    expect([count('graph'), count('records'), count('workflows')]).toEqual([1, 0, 2]);
    client.clear();
});

test('signals during a fetch never cancel it, and are answered by one more fetch carrying the newest', async () => {
    const { client, signal, count, seen, hold, release } = await page();
    hold();
    await signal(42, 1);
    for (const at of [2, 3, 4, 5]) await signal(42, at);
    expect(count('graph')).toBe(1);
    await Bun.sleep(1100);
    release();
    await Bun.sleep(20);
    expect(count('graph')).toBe(2);
    expect(seen).toEqual([1, 5]);
    client.clear();
});
