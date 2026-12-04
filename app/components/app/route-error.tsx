import { useEffect, useState, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { ErrorComponent, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { isUpdating, recover, updatingRetryMs, withinUpdateWindow } from '~/lib/updating';

export function RouteError(props: ErrorComponentProps): ReactNode {
    const router = useRouter();
    const [attempt, setAttempt] = useState(0);
    const [gaveUp, setGaveUp] = useState(false);
    const updating = isUpdating(props.error) && !gaveUp;
    useEffect(() => {
        if (!updating) return;
        const timer = window.setTimeout(async () => {
            if (!withinUpdateWindow(Date.now())) return setGaveUp(true);
            const { queryClient } = router.options.context as { queryClient: QueryClient };
            if (!(await recover(queryClient, router))) setAttempt(attempt + 1);
        }, updatingRetryMs);
        return () => window.clearTimeout(timer);
    }, [updating, attempt, router]);
    if (!updating) return <ErrorComponent {...props} />;
    return (
        <p role="status" className="text-muted-foreground frame py-10">
            Updating…
        </p>
    );
}
