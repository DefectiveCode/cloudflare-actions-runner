import { useEffect, useState } from 'react';
import { useLeaveSession } from './leave-session';
import { livePolicy } from './live/policy';
import { useLiveSocket } from './live/use-live-socket';
import { livePath } from './session';

export function useLiveUpdates(): void {
    useLiveSocket({ path: livePath, policy: livePolicy, onSignedOut: useLeaveSession() });
}

export function useNow(snapshotAt: string): string {
    const [now, setNow] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return new Date(Math.max(Date.parse(snapshotAt), now)).toISOString();
}
