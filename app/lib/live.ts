import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { livePath } from './session';
import { snapshotKey } from './snapshot';

const debounceMs = 250;
const backoffCapMs = 30_000;

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    useEffect(() => {
        let socket: WebSocket | undefined;
        let refresh: number | undefined;
        let failures = 0;
        const invalidate = () => {
            refresh ??= window.setTimeout(() => {
                refresh = undefined;
                void queryClient.invalidateQueries({ queryKey: snapshotKey });
            }, debounceMs);
        };
        const connect = () => {
            socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
            socket.onopen = () => {
                failures = 0;
                invalidate();
            };
            socket.onmessage = invalidate;
            socket.onclose = () => {
                invalidate();
                reconnect = window.setTimeout(connect, Math.min(1000 * 2 ** failures++, backoffCapMs));
            };
        };
        let reconnect = window.setTimeout(connect);
        return () => {
            window.clearTimeout(reconnect);
            window.clearTimeout(refresh);
            if (!socket) return;
            socket.onclose = null;
            socket.close();
        };
    }, [queryClient]);
}

export function useNow(snapshotAt: string): string {
    const [now, setNow] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return new Date(Math.max(Date.parse(snapshotAt), now)).toISOString();
}
