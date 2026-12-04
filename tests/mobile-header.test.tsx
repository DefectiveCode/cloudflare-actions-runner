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
