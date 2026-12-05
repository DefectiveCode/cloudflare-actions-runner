import { expect, spyOn, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createLiveRefresh } from '../app/lib/live/client';
import { liveKeys } from '../app/lib/live/keys';
import { livePolicy } from '../app/lib/live/policy';
import { decodeInvalidation, encodeInvalidation, everyKey } from '../app/lib/live/protocol';
import { createPublisher } from '../app/server/live';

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
    observe('records', [...liveKeys.runRecordsFor(5, 42)], {});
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
    await live.message(encodeInvalidation([liveKeys.runRecordsFor(5, 99)], 5));
    expect(count('records')).toBe(0);
    await live.message(encodeInvalidation([liveKeys.runRecordsFor(5, 42)], 6));
    expect(count('records')).toBe(1);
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

function recorded() {
    const client = new QueryClient();
    const log: string[] = [];
    client.invalidateQueries = async (filters) => void log.push(filters?.queryKey ? filters.queryKey.join('/') : '*');
    const router = { invalidate: async () => void log.push('router') };
    return { live: createLiveRefresh(client, router, livePolicy), log };
}

const everyLiveKey = livePolicy.keys.map((key) => key.join('/'));

test('a session key refreshes the route before every query, and an unknown message or collapsed one refreshes only live keys', async () => {
    const { live, log } = recorded();
    await live.message(encodeInvalidation([liveKeys.team, liveKeys.session], 1));
    expect(log.splice(0)).toEqual(['router', '*']);
    await live.message(JSON.stringify({ v: 2, type: 'later' }));
    expect(log.splice(0)).toEqual(everyLiveKey);
    await live.message(encodeInvalidation([everyKey], 1));
    expect(log.splice(0)).toEqual(everyLiveKey);
    expect(everyLiveKey).toContain('email-settings');
});

test('a reconnect refreshes the route and every live key after a delay of at most two seconds, once', async () => {
    const { live, log } = recorded();
    const random = spyOn(Math, 'random').mockReturnValue(0.5);
    live.reopened();
    live.reopened();
    random.mockRestore();
    await Bun.sleep(500);
    expect(log).toEqual([]);
    await Bun.sleep(700);
    expect(log).toEqual(['router', ...everyLiveKey]);
});

test('the publisher sends each connection only its audience’s keys, once each, and collapses a flood without widening it', async () => {
    const received: Record<string, unknown[]> = { ada: [], vic: [] };
    const recipient = (userId: string, role: string) => ({
        userId,
        role,
        send: (data: string) => void received[userId].push(decodeInvalidation(data)!.keys),
    });
    const publish = createPublisher({ recipients: () => [recipient('ada', 'admin'), recipient('vic', 'viewer')] });
    publish([liveKeys.snapshot, liveKeys.snapshot], 'everyone');
    publish([liveKeys.team], 'admins');
    publish([liveKeys.board], 'everyone');
    publish([liveKeys.emailSettings], { users: ['vic'] });
    await Bun.sleep(200);
    expect(received).toEqual({ ada: [[['snapshot'], ['board']], [['team']]], vic: [[['snapshot'], ['board']], [['email-settings']]] });
    publish([liveKeys.team], 'admins');
    expect(received.ada).toHaveLength(2);
    await Bun.sleep(200);
    received.ada.length = 0;
    received.vic.length = 0;
    publish(
        Array.from({ length: 30 }, (_, id) => ['runner-output', id]),
        'admins'
    );
    publish([liveKeys.session], { users: ['ada'] });
    await Bun.sleep(200);
    expect(received).toEqual({ ada: [[[]], [['session']]], vic: [] });
});

test('a signal for a run the tab shows nothing about leaves no trace, and dispose drops a pending refetch', async () => {
    const { client, live, signal, count } = await page();
    await signal(99, 1);
    expect(client.getQueryData(liveKeys.runSignal(5, 99))).toBeUndefined();
    await signal(42, 2);
    await signal(42, 3);
    expect(count('graph')).toBe(1);
    live.dispose();
    await Bun.sleep(1200);
    expect(count('graph')).toBe(1);
    client.clear();
});

test('a message that is not a well-formed invalidation refreshes every live key', async () => {
    const { live, log } = recorded();
    for (const data of [
        '{oops',
        JSON.stringify({ v: 1, type: 'invalidate' }),
        JSON.stringify({ v: 1, type: 'invalidate', keys: ['team'], at: 1 }),
        JSON.stringify({ v: 1, type: 'invalidate', keys: [['team']] }),
    ]) {
        await live.message(data);
        expect([data, log.splice(0)]).toEqual([data, everyLiveKey]);
    }
});

test('a reconnect still waiting on the router when the page is torn down refreshes nothing', async () => {
    const routed = Promise.withResolvers<void>();
    let invalidating = false;
    const client = new QueryClient();
    const log: unknown[] = [];
    client.invalidateQueries = async (filters) => void log.push(filters);
    const live = createLiveRefresh(client, { invalidate: () => ((invalidating = true), routed.promise) }, livePolicy);
    const random = spyOn(Math, 'random').mockReturnValue(0);
    live.reopened();
    random.mockRestore();
    await Bun.sleep(20);
    expect(invalidating).toBe(true);
    live.dispose();
    routed.resolve();
    await Bun.sleep(20);
    expect(log).toEqual([]);
});

test('a queued run refetch is dropped once the tab no longer has a query for the run', async () => {
    const { client, signal } = await page();
    await signal(42, 1);
    await signal(42, 2);
    client.removeQueries({ queryKey: liveKeys.runGraph });
    client.removeQueries({ queryKey: liveKeys.runWorkflows });
    await Bun.sleep(1200);
    expect(client.getQueryData<number>(liveKeys.runSignal(5, 42))).toBe(1);
    client.clear();
});
