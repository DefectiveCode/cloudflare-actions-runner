import { expect, mock, test } from 'bun:test';
import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, isRedirect, RouterProvider } from '@tanstack/react-router';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { TooltipProvider } from '../app/components/ui/tooltip';
import { adminOnly } from '../app/lib/member';
import { blockedMessage, fixtureClient } from '../app/lib/playground/client';
import { playgroundEmails } from '../app/lib/playground/emails';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({
    adminOnly,
    useMember: () => ({ id: 'ada', sessionId: 's', role: 'admin', name: 'Ada', image: null, timezone: 'UTC' }),
    useIsAdmin: () => true,
}));

const { sections } = await import('../app/components/playground/sections');
const { Isolated } = await import('../app/components/playground/isolated');

test('every playground section renders its real components from fixtures', async () => {
    for (const [id, title, Section] of sections) {
        const page = () => (
            <QueryClientProvider client={new QueryClient()}>
                <TooltipProvider>
                    <Section />
                </TooltipProvider>
            </QueryClientProvider>
        );
        const router = createRouter({ routeTree: createRootRoute({ component: page }), history: createMemoryHistory() });
        await router.load();
        expect(renderToStaticMarkup(<RouterProvider router={router} />).length, `${id}: ${title}`).toBeGreaterThan(200);
    }
});

test('the isolated router is mounted on the client only, so the server and the first client render agree', () => {
    const context = {
        member: { id: 'ada', sessionId: 's', role: 'admin' as const, name: 'Ada', image: null, timezone: 'UTC' },
        resetOwnerEnabled: false,
        queryClient: new QueryClient(),
    };
    expect(renderToString(<Isolated context={context} content={() => <p>specimen</p>} />)).toBe('<div></div>');
});

test('the playground renders every email and link page', async () => {
    const emails = await playgroundEmails('https://runners.example');
    expect(emails.map(({ html }) => html.includes('class="surface"'))).toEqual(Array(11).fill(true));
});

test('a fixture client never calls the real query or mutation functions', async () => {
    const real = mock(async () => 'real');
    const client = fixtureClient([[['known'], 'fixture']]);
    expect(new QueryObserver(client, { queryKey: ['known'], queryFn: real }).getCurrentResult().data).toBe('fixture');
    const unknown = new QueryObserver(client, { queryKey: ['unknown'], queryFn: real });
    const unsubscribe = unknown.subscribe(() => {});
    await expect(new MutationObserver(client, { mutationFn: real }).mutate()).rejects.toThrow(blockedMessage);
    expect(unknown.getCurrentResult().status).toBe('pending');
    expect(real).not.toHaveBeenCalled();
    unsubscribe();
    client.clear();
});

test('the playground is admin-only, covers its sub-pages, and nothing links to it', async () => {
    const { Route } = await import('../app/routes/_owner/playground');
    expect(Route.options.beforeLoad).toBe(adminOnly);
    const guard = (role: 'admin' | 'viewer') => {
        try {
            adminOnly({ context: { member: { id: 'm', sessionId: 's', role, name: 'M', image: null, timezone: null } } });
        } catch (error) {
            return error;
        }
    };
    expect(guard('admin')).toBeUndefined();
    const refused = guard('viewer');
    expect(isRedirect(refused) && refused.options.to).toBe('/');

    const tree = await Bun.file('app/routeTree.gen.ts').text();
    for (const child of ['PlaygroundIndex', 'PlaygroundGraph']) {
        expect(tree).toMatch(new RegExp(`OwnerPlayground${child.slice(10)}Route[\\s\\S]*?parentRoute: typeof OwnerPlaygroundRoute`));
    }

    const linking = [];
    for await (const file of new Bun.Glob('{components/{app,dashboard,email},lib,routes}/**/*.{ts,tsx}').scan('app')) {
        if (file.includes('playground')) continue;
        if (/['"`]\/playground/.test(await Bun.file(`app/${file}`).text())) linking.push(file);
    }
    expect(linking).toEqual([]);
    expect(await Bun.file('app/routes/__root.tsx').text()).toContain("{ name: 'robots', content: 'noindex, nofollow' }");
});
