import { useEffect, useState, type ReactNode } from 'react';
import { ErrorComponent, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { isUpdating, retryRoute, routeMayRetry, updatingRetryMs } from '~/lib/updating';

export function RouteError(props: ErrorComponentProps): ReactNode {
    const router = useRouter();
    const [retried, setRetried] = useState(0);
    const updating = isUpdating(props.error) && routeMayRetry(router);
    useEffect(() => {
        if (!updating) return;
        const timer = window.setTimeout(() => void retryRoute(router).then(() => setRetried(retried + 1)), updatingRetryMs);
        return () => window.clearTimeout(timer);
    }, [updating, retried, router]);
    if (!updating) return <ErrorComponent {...props} />;
    return (
        <p role="status" className="text-muted-foreground frame py-10">
            Updating…
        </p>
    );
}
