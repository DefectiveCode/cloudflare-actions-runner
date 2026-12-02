import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { WebSocket } from 'partysocket';
import { livePath, sessionEnded, signedOutMessage } from './session';
import { searchKey, snapshotKey } from './snapshot';

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    useEffect(() => {
        const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
        const refresh = () =>
            Promise.all([queryClient.invalidateQueries({ queryKey: snapshotKey }), queryClient.invalidateQueries({ queryKey: searchKey })]);
        const leave = () => {
            socket.close();
            void navigate({ to: '/sign-in' }).then(() => queryClient.clear());
        };
        socket.addEventListener('open', refresh);
        socket.addEventListener('message', ({ data }) => (data === signedOutMessage ? leave() : refresh()));
        socket.addEventListener('close', ({ code }) => code === sessionEnded && leave());
        return () => socket.close();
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
