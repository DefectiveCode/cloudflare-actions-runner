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
    const history = createMemoryHistory({ initialEntries: [`/${location.hash}`] });
    return createRouter({ routeTree: root.addChildren([index, anywhere]), history, context, defaultPreload: false });
}

type IsolatedProps = { context: PlaygroundContext; content: ComponentType };

function Mounted({ context, content }: IsolatedProps): ReactNode {
    const [router] = useState(() => isolatedRouter(context, content));
    return <RouterProvider router={router as never} />;
}

export function Isolated(props: IsolatedProps): ReactNode {
    return (
        <div onClickCapture={stayHere}>
            <ClientOnly>
                <Mounted {...props} />
            </ClientOnly>
        </div>
    );
}
