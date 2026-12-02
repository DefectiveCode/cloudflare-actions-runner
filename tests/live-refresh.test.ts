import { expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { onLiveMessage, runGraphKey, runRecordsKey, runSignalKey, runWorkflowsKey } from '../app/lib/live-refresh';
import { changedMessage } from '../app/lib/session';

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
                if (name === 'graph') seen.push(client.getQueryData<number>(runSignalKey(5, 42)) ?? 0);
                await held?.promise;
                return data;
            },
        }).subscribe(() => {});
    observe('graph', [...runGraphKey, 5, 42], {});
    observe('records', runRecordsKey, {});
    observe('workflows', [...runWorkflowsKey, 5, 42], [{ runId: 42 }, { runId: 43 }]);
    await Bun.sleep(5);
    started.length = 0;
    seen.length = 0;
    const signal = (runId: number, at: number, repoId = 5) => onLiveMessage(client, JSON.stringify({ repoId, runId, at }));
    const count = (name: string) => started.filter((entry) => entry === name).length;
    return {
        client,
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
    const { client, signal, count } = await page();
    await Promise.all([signal(99, 1), signal(42, 2, 6), onLiveMessage(client, changedMessage)]);
    expect([count('graph'), count('records'), count('workflows')]).toEqual([0, 0, 0]);
    await signal(43, 3);
    expect([count('graph'), count('workflows')]).toEqual([0, 1]);
    await signal(42, 4);
    expect([count('graph'), count('records'), count('workflows')]).toEqual([1, 0, 2]);
    client.clear();
});

test('signals during a fetch never cancel it, and are answered by one more fetch carrying the newest', async () => {
    const { client, signal, count, seen, hold, release } = await page();
    hold();
    const first = signal(42, 1);
    const later = [2, 3, 4, 5].map((at) => signal(42, at));
    await Bun.sleep(5);
    expect(count('graph')).toBe(1);
    release();
    await Promise.all([first, ...later]);
    expect(count('graph')).toBe(2);
    expect(seen).toEqual([1, 5]);
    client.clear();
});
