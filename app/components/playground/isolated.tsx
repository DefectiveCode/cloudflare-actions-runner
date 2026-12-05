import { useState, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { ClientOnly, createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { Fixtures } from '~/components/playground/kit';
import type { Member } from '~/lib/team';

export type PlaygroundContext = { member: Member; resetOwnerEnabled: boolean; queryClient: QueryClient };

function stayHere(event: MouseEvent) {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (link && new URL(link.href, location.href).origin === location.origin) event.preventDefault();
}

function isolatedRouter(context: PlaygroundContext, Content: ComponentType) {
    const root = createRootRoute({
        component: () => (
            <Fixtures>
                <Content />
            </Fixtures>
        ),
    });
    const index = createRoute({ getParentRoute: () => root, path: '/', component: () => null });
    const anywhere = createRoute({ getParentRoute: () => root, path: '$', component: () => null });
    return createRouter({ routeTree: root.addChildren([index, anywhere]), history: createMemoryHistory(), context, defaultPreload: false });
}

export function Isolated({ context, content }: { context: PlaygroundContext; content: ComponentType }): ReactNode {
    const [router] = useState(() => isolatedRouter(context, content));
    return (
        <div onClickCapture={stayHere}>
            <ClientOnly>
                <RouterProvider router={router as never} />
            </ClientOnly>
        </div>
    );
}
