import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

let admin = true;

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => admin }));

const { SettingsHeader } = await import('../app/components/app/settings-header');

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = () =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <SettingsHeader />
        </RouterContextProvider>
    );

test('an admin sees the Team and System health tabs between Limits and Installation, and a viewer sees no tabs at all', () => {
    admin = true;
    const tabs = [...render().matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(([, href, label]) => [href, label]);
    expect(tabs).toEqual([
        ['/settings', 'Your settings'],
        ['/settings/limits', 'Limits'],
        ['/settings/team', 'Team'],
        ['/settings/health', 'System health'],
        ['/settings/installation', 'Installation'],
    ]);
    admin = false;
    expect(render()).not.toContain('<nav');
});
