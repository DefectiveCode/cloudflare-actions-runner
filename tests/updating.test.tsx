import { expect, setSystemTime, test } from 'bun:test';
import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { RouteError } from '../app/components/app/route-error';
import {
    endIncident,
    isUpdating,
    recover,
    retryable,
    retryWhileUpdating,
    trackUpdating,
    updatingWindowMs,
    withinUpdateWindow,
} from '../app/lib/updating';
import { start } from './runtime';

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = (error: Error) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <RouteError error={error} reset={() => {}} />
        </RouterContextProvider>
    );

async function missingMethodError() {
    const runtime = start(
        `import { DurableObject } from 'cloudflare:workers';
        export class Old extends DurableObject {}
        export default {
            async fetch(request, env) {
                return env.OLD.getByName('installation').board().catch((error) => new Response(error.message));
            },
        };`,
        { durableObjects: { OLD: { className: 'Old', useSQLite: true } } }
    );
    const message = await (await fetch(await runtime.ready)).text();
    await runtime.dispose();
    return new Error(message);
}

const inBrowser = async (work: () => unknown) => {
    Object.assign(globalThis, { document: {} });
    try {
        await work();
    } finally {
        Reflect.deleteProperty(globalThis, 'document');
    }
};

test('only the exact missing-method error from an older Durable Object reads as updating', async () => {
    const skew = await missingMethodError();
    expect(isUpdating(skew)).toBe(true);
    expect(isUpdating(new Error('This provider does not implement the method you called'))).toBe(false);
    expect(isUpdating(new Error(`${skew.message} Then something else broke.`))).toBe(false);
    expect(render(skew)).toContain('Updating…');
    expect(render(new Error('Nope'))).toContain('Something went wrong');
});

test('an incident has one deadline that quiet spells do not move, and only recovery starts another', async () => {
    const start = 1_000_000;
    endIncident();
    expect(withinUpdateWindow(start)).toBe(true);
    expect(withinUpdateWindow(start + updatingWindowMs - 1)).toBe(true);
    expect(withinUpdateWindow(start + updatingWindowMs)).toBe(false);
    expect(withinUpdateWindow(start + updatingWindowMs * 3)).toBe(false);
    endIncident();
    expect(withinUpdateWindow(start + updatingWindowMs * 3)).toBe(true);
    endIncident();

    const skew = await missingMethodError();
    expect(retryWhileUpdating(0, skew)).toBe(false);
    await inBrowser(() => expect([retryWhileUpdating(50, skew), retryWhileUpdating(0, new Error('Nope'))]).toEqual([true, false]));
    endIncident();
});

test('a route that failed during a deploy keeps its error screen while only the failed query is retried, then loads', async () => {
    const skew = await missingMethodError();
    const calls = { board: 0, limits: 0 };
    let deployed = false;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const board = {
        queryKey: ['board'],
        queryFn: async () => {
            calls.board++;
            if (!deployed) throw skew;
            return 'board';
        },
    };
    const limits = { queryKey: ['limits'], queryFn: async () => ++calls.limits };
    const root = createRootRoute({
        loader: () => Promise.all([queryClient.ensureQueryData(limits), queryClient.ensureQueryData(board)]),
    });
    const app = createRouter({ routeTree: root, history: createMemoryHistory(), context: { queryClient } });
    await app.load();
    const status = () => app.state.matches[0].status;
    expect(status()).toBe('error');

    expect(await recover(queryClient, app)).toBe(false);
    expect(await recover(queryClient, app)).toBe(false);
    expect(status()).toBe('error');
    expect(render(app.state.matches[0].error as Error)).toContain('Updating…');
    expect(calls).toEqual({ board: 3, limits: 1 });

    deployed = true;
    expect(await recover(queryClient, app)).toBe(true);
    expect(status()).toBe('success');
    expect(calls).toEqual({ board: 4, limits: 1 });
});

test('a query such as the runner output stays pending through retries and then succeeds', async () => {
    const skew = await missingMethodError();
    endIncident();
    const queryClient = new QueryClient();
    const stop = trackUpdating(queryClient);
    let attempts = 0;
    const seen: string[] = [];
    await inBrowser(async () => {
        const observer = new QueryObserver(queryClient, {
            queryKey: ['runner-output', 'runner-1'],
            queryFn: async () => {
                if (++attempts < 6) throw skew;
                return 'output';
            },
            retry: retryWhileUpdating,
            retryDelay: 1,
        });
        await new Promise<void>((resolve) => {
            const unsubscribe = observer.subscribe(({ status, failureReason }) => {
                seen.push(`${status}${failureReason && isUpdating(failureReason) ? ' updating' : ''}`);
                if (status === 'pending') return;
                unsubscribe();
                resolve();
            });
        });
    });
    stop();
    expect(seen.slice(1, -1).every((state) => state === 'pending updating')).toBe(true);
    expect(seen.at(-1)).toBe('success');
    expect(attempts).toBe(6);
});

async function retriedAfterTheDeadline(pause: () => void, resume: () => void) {
    const skew = await missingMethodError();
    endIncident();
    const queryClient = new QueryClient();
    queryClient.mount();
    let sent = 0;
    await inBrowser(async () => {
        const observer = new QueryObserver(queryClient, {
            queryKey: ['history'],
            queryFn: retryable(async () => {
                sent++;
                throw skew;
            }),
            retry: retryWhileUpdating,
            retryDelay: 20,
        });
        const settled = Promise.withResolvers<void>();
        let paused = false;
        const unsubscribe = observer.subscribe(({ status, failureCount }) => {
            if (status === 'error') settled.resolve();
            else if (failureCount === 1 && !paused) {
                paused = true;
                pause();
                setSystemTime(new Date(Date.now() + updatingWindowMs + 1));
                setTimeout(resume, 50);
            }
        });
        await settled.promise;
        unsubscribe();
    });
    queryClient.unmount();
    setSystemTime();
    endIncident();
    return sent;
}

test('no retry is sent once the deadline has passed, whether it waited out the delay or an offline spell', async () => {
    expect(
        await retriedAfterTheDeadline(
            () => {},
            () => {}
        )
    ).toBe(1);
    expect(
        await retriedAfterTheDeadline(
            () => onlineManager.setOnline(false),
            () => onlineManager.setOnline(true)
        )
    ).toBe(1);
}, 10_000);

test('recovering a route sends nothing while offline or past the deadline', async () => {
    const skew = await missingMethodError();
    endIncident();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let sent = 0;
    await queryClient
        .fetchQuery({
            queryKey: ['board'],
            queryFn: async () => {
                sent++;
                throw skew;
            },
        })
        .catch(() => {});
    let invalidated = 0;
    const app = { invalidate: async () => void invalidated++ };

    onlineManager.setOnline(false);
    expect(await recover(queryClient, app)).toBe(false);
    onlineManager.setOnline(true);
    withinUpdateWindow(Date.now() - updatingWindowMs - 1);
    expect(await recover(queryClient, app)).toBe(false);
    expect([sent, invalidated]).toEqual([1, 0]);
    endIncident();
});

test('an incident is let go when the failing query settles or is removed', async () => {
    const skew = await missingMethodError();
    const queryClient = new QueryClient();
    const stop = trackUpdating(queryClient);
    const expired = () => withinUpdateWindow(Date.now() - updatingWindowMs - 1);
    const stillExpired = () => !withinUpdateWindow(Date.now());
    const failOnce = (key: string, then: () => Promise<string>) => {
        let calls = 0;
        return queryClient
            .fetchQuery({ queryKey: [key], queryFn: () => (calls++ ? then() : Promise.reject(skew)), retry: 1, retryDelay: 1 })
            .catch(() => {});
    };

    endIncident();
    expired();
    await failOnce('other-error', () => Promise.reject(new Error('Not signed in')));
    expect(stillExpired()).toBe(false);

    endIncident();
    const hanging = Promise.withResolvers<string>();
    const pending = failOnce('removed', () => hanging.promise);
    await Bun.sleep(20);
    expired();
    queryClient.removeQueries({ queryKey: ['removed'] });
    expect(stillExpired()).toBe(false);
    hanging.resolve('late');
    await pending;
    stop();
    endIncident();
});
