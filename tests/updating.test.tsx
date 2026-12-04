import { expect, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { RouteError } from '../app/components/app/route-error';
import { isUpdating, retryWhileUpdating } from '../app/lib/updating';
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

test('the error a newer Worker gets from an older Durable Object reads as updating, and other errors do not', async () => {
    const skew = await missingMethodError();
    expect(skew.message).toContain('board');
    expect(isUpdating(skew)).toBe(true);
    expect(retryWhileUpdating(0, skew)).toBe(false);
    Object.assign(globalThis, { document: {} });
    const inBrowser = [retryWhileUpdating(0, skew), retryWhileUpdating(3, skew), retryWhileUpdating(0, new Error('Nope'))];
    Reflect.deleteProperty(globalThis, 'document');
    expect(inBrowser).toEqual([true, false, false]);

    const calm = render(skew);
    expect(calm).toContain('Updating…');
    expect(calm).not.toContain('Something went wrong');
    expect(render(new Error('Nope'))).toContain('Something went wrong');
});
