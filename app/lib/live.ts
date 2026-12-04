import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { WebSocket } from 'partysocket';
import { onLiveMessage, onLiveOpen, refreshProfile } from './live-refresh';
import { clearTheme } from './theme';
import { livePath, profileMessage, sessionEnded, signedOutMessage, signInPath } from './session';

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const router = useRouter();
    useEffect(() => {
        const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
        const leave = () => {
            socket.close();
            clearTheme();
            void navigate({ to: signInPath }).then(() => queryClient.clear());
        };
        socket.addEventListener('open', () => onLiveOpen(queryClient));
        socket.addEventListener('message', ({ data }) => {
            if (data === signedOutMessage) leave();
            else if (data === profileMessage) void refreshProfile(queryClient, router);
            else void onLiveMessage(queryClient, data);
        });
        socket.addEventListener('close', ({ code }) => code === sessionEnded && leave());
        return () => socket.close();
    }, [queryClient, navigate, router]);
}

export function useNow(snapshotAt: string): string {
    const [now, setNow] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return new Date(Math.max(Date.parse(snapshotAt), now)).toISOString();
}
