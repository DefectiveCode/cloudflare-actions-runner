import { useEffect, useState, type ReactNode } from 'react';
import { ErrorComponent, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { isUpdating, updatingAttempts, updatingRetryMs } from '~/lib/updating';

export function RouteError(props: ErrorComponentProps): ReactNode {
    const router = useRouter();
    const [attempt, setAttempt] = useState(0);
    const updating = isUpdating(props.error) && attempt < updatingAttempts;
    useEffect(() => {
        if (!updating) return;
        const timer = window.setTimeout(() => {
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
