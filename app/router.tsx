import { createRouter } from '@tanstack/react-router';
import { QueryClient } from '@tanstack/react-query';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { RouteError } from './components/app/route-error';
import { endIncident, trackUpdating } from './lib/updating';
import { routeTree } from './routeTree.gen';

export function getRouter(): ReturnType<typeof createRouter<typeof routeTree>> {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, gcTime: 30 * 60 * 1000 } } });
    const router = createRouter({
        routeTree,
        context: { queryClient },
        scrollRestoration: true,
        defaultPreload: 'intent',
        defaultPreloadStaleTime: 0,
        defaultErrorComponent: RouteError,
    });
    setupRouterSsrQueryIntegration({ router, queryClient });
    trackUpdating(queryClient);
    router.subscribe('onResolved', () => {
        if (router.state.matches.every(({ status }) => status === 'success')) endIncident();
    });
    return router;
}

declare module '@tanstack/react-router' {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
}
