export const updatingRetryMs = 10 * 1000;
export const updatingRetries = 18;

const missingMethod = /^The RPC receiver does not implement the method "[\w$]+"\.$/;

export const isUpdating = (error: unknown) => error instanceof Error && missingMethod.test(error.message);

export const updatingRetry = {
    retry: (failures: number, error: Error) => typeof document !== 'undefined' && failures < updatingRetries && isUpdating(error),
    retryDelay: updatingRetryMs,
};

type Retried = {
    invalidate: () => Promise<void>;
    subscribe: (event: 'onResolved', listener: () => void) => () => void;
    state: { matches: readonly { status: string }[] };
};

const routeRetries = new WeakMap<Retried, number>();

export const routeMayRetry = (router: Retried) => (routeRetries.get(router) ?? 0) < updatingRetries;

export async function retryRoute(router: Retried) {
    routeRetries.set(router, (routeRetries.get(router) ?? 0) + 1);
    await router.invalidate();
}

export const watchRouteRetries = (router: Retried) =>
    router.subscribe('onResolved', () => {
        if (router.state.matches.every(({ status }) => status === 'success')) routeRetries.delete(router);
    });
