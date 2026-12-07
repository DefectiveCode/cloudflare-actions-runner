import { useEffect, useState } from 'react';

export function useRedirectLatch() {
    const [redirecting, setRedirecting] = useState(false);
    useEffect(() => {
        if (!redirecting) return;
        const reset = () => setRedirecting(false);
        window.addEventListener('pageshow', reset);
        return () => window.removeEventListener('pageshow', reset);
    }, [redirecting]);
    return [redirecting, () => setRedirecting(true)] as const;
}
