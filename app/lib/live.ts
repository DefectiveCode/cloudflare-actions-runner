import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { WebSocket } from 'partysocket';
import { onLiveMessage, onLiveOpen } from './live-refresh';
import { livePath, sessionEnded, signedOutMessage, signInPath } from './session';

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    useEffect(() => {
        const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
        const leave = () => {
            socket.close();
            void navigate({ to: signInPath }).then(() => queryClient.clear());
        };
        socket.addEventListener('open', () => onLiveOpen(queryClient));
        socket.addEventListener('message', ({ data }) => (data === signedOutMessage ? leave() : onLiveMessage(queryClient, data)));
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
