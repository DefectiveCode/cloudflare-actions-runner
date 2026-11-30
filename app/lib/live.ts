import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { random, throttle } from 'es-toolkit';
import { livePath, sessionEnded, signedOutMessage } from './session';
import { searchKey, snapshotKey } from './snapshot';

const throttleMs = 250;
const backoffCapMs = 30_000;
const stableMs = 30_000;

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    useEffect(() => {
        let socket: WebSocket | undefined;
        let stable: number | undefined;
        let failures = 0;
        const refreshers = [snapshotKey, searchKey].map((queryKey) => {
            const refetch = throttle(async () => {
                const joined = queryClient.isFetching({ queryKey }) > 0;
                await queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
                if (joined) refetch();
            }, throttleMs);
            return refetch;
        });
        const refresh = () => refreshers.forEach((refetch) => refetch());
        const leave = () => {
            socket!.onmessage = null;
            socket!.onclose = null;
            void navigate({ to: '/sign-in' }).then(() => queryClient.clear());
        };
        const connect = () => {
            socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
            socket.onopen = () => {
                stable = window.setTimeout(() => (failures = 0), stableMs);
                refresh();
            };
            socket.onmessage = ({ data }) => (data === signedOutMessage ? leave() : refresh());
            socket.onclose = ({ code }) => {
                window.clearTimeout(stable);
                if (code === sessionEnded) return leave();
                refresh();
                const delay = Math.min(1000 * 2 ** failures++, backoffCapMs);
                reconnect = window.setTimeout(connect, random(delay / 2, delay));
            };
        };
        let reconnect = window.setTimeout(connect);
        return () => {
            window.clearTimeout(reconnect);
            window.clearTimeout(stable);
            refreshers.forEach((refetch) => refetch.cancel());
            if (!socket) return;
            socket.onclose = null;
            socket.close();
        };
    }, [queryClient, navigate]);
}

export function useNow(snapshotAt: string): string {
    const [now, setNow] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return new Date(Math.max(Date.parse(snapshotAt), now)).toISOString();
}
