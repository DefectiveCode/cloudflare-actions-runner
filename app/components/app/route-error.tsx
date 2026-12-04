import { useEffect, useState, type ReactNode } from 'react';
import { ErrorComponent, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { isUpdating, updatingRetryMs, withinUpdateWindow } from '~/lib/updating';

export function RouteError(props: ErrorComponentProps): ReactNode {
    const router = useRouter();
    const [attempt, setAttempt] = useState(0);
    const [gaveUp, setGaveUp] = useState(false);
    const updating = isUpdating(props.error) && !gaveUp;
    useEffect(() => {
        if (!updating) return;
        const timer = window.setTimeout(() => {
            if (!withinUpdateWindow(Date.now())) return setGaveUp(true);
            setAttempt(attempt + 1);
            void router.invalidate();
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
