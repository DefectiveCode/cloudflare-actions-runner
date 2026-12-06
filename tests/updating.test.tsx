import { expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { RouteError } from '../app/components/app/route-error';
import { isUpdating, retryRoute, routeMayRetry, updatingRetries, updatingRetry, updatingRetryMs, watchRouteRetries } from '../app/lib/updating';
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

test('a query retries that error alone, in the browser, a fixed number of times covering about three minutes', async () => {
    const skew = await missingMethodError();
    expect(updatingRetry.retry(0, skew)).toBe(false);
    await inBrowser(() =>
        expect([
            updatingRetry.retry(0, skew),
            updatingRetry.retry(updatingRetries - 1, skew),
            updatingRetry.retry(updatingRetries, skew),
            updatingRetry.retry(0, new Error('Nope')),
        ]).toEqual([true, true, false, false])
    );
    expect(updatingRetry.retryDelay).toBe(updatingRetryMs);
    expect(updatingRetries * updatingRetryMs).toBe(3 * 60 * 1000);
});

async function failingApp() {
    const skew = await missingMethodError();
    const deploy = { done: false };
    const app = createRouter({
        routeTree: createRootRoute({
            loader: () => {
                if (!deploy.done) throw new Error(skew.message);
            },
        }),
        history: createMemoryHistory(),
        isServer: false,
        origin: 'http://localhost',
    });
    watchRouteRetries(app);
    await app.load();
    return { app, deploy, status: () => app.state.matches[0].status };
}

test('a route that failed during a deploy keeps saying it is updating and then loads in place', async () => {
    const { app, deploy, status } = await failingApp();
    await retryRoute(app);
    await retryRoute(app);
    expect(status()).toBe('error');
    expect(render(app.state.matches[0].error as Error)).toContain('Updating…');

    deploy.done = true;
    await retryRoute(app);
    expect(status()).toBe('success');
});

test('a route gives up after the same number of retries, and a recovery restores them', async () => {
    const { app, deploy } = await failingApp();
    for (let attempt = 0; attempt < updatingRetries; attempt++) {
        expect(routeMayRetry(app)).toBe(true);
        await retryRoute(app);
    }
    expect(routeMayRetry(app)).toBe(false);
    deploy.done = true;
    await retryRoute(app);
    expect(routeMayRetry(app)).toBe(true);
});

test('a query such as the runner output stays pending through retries and then succeeds', async () => {
    const skew = await missingMethodError();
    const queryClient = new QueryClient();
    let attempts = 0;
    const seen: string[] = [];
    await inBrowser(async () => {
        const observer = new QueryObserver(queryClient, {
            queryKey: ['runner-output', 'runner-1'],
            queryFn: async () => {
                if (++attempts < 6) throw skew;
                return 'output';
            },
            retry: updatingRetry.retry,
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
    expect(seen.slice(1, -1).every((state) => state === 'pending updating')).toBe(true);
    expect(seen.at(-1)).toBe('success');
    expect(attempts).toBe(6);
});

test('any route that resolves afterwards, such as a navigation, restores the retries', async () => {
    const { app, deploy } = await failingApp();
    for (let attempt = 0; attempt < updatingRetries; attempt++) await retryRoute(app);
    expect(routeMayRetry(app)).toBe(false);
    deploy.done = true;
    await app.invalidate();
    expect(routeMayRetry(app)).toBe(true);
});
