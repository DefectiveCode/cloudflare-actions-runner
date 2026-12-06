import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => false }));
mock.module('~/components/dashboard/limits-dialog', () => ({ LimitsDialog: () => null }));

const { MobileMenu } = await import('../app/components/app/mobile-menu');

test('the menu button is only for narrow screens', () => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    const markup = renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
            <RouterContextProvider router={router}>
                <MobileMenu limits={undefined} />
            </RouterContextProvider>
        </QueryClientProvider>
    );
    expect(markup).toStartWith('<div class="md:hidden">');
    expect(markup).toContain('aria-label="Menu"');
    expect(markup).toContain('aria-haspopup="dialog"');
});

test('the menu drawer is built from the dialog wrappers, with no second set', async () => {
    const source = await Bun.file('app/components/app/mobile-menu.tsx').text();
    expect(source).toContain("from '~/components/ui/dialog'");
    expect(await Bun.file('app/components/ui/sheet.tsx').exists()).toBe(false);
});

test('the menu reads the role through the shared hook, and leaving a session is written once', async () => {
    const read = (file: string) => Bun.file(file).text();
    expect(await read('app/components/app/mobile-menu.tsx')).toContain('useIsAdmin()');
    for (const file of ['app/lib/live.ts', 'app/lib/use-sign-out.ts']) {
        expect(await read(file)).toContain('useLeaveSession()');
        expect(await read(file)).not.toContain('queryClient.clear()');
    }
});
