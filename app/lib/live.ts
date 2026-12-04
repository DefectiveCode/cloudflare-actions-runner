import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { WebSocket } from 'partysocket';
import { useLeaveSession } from './leave-session';
import { onLiveMessage, onLiveOpen, refreshProfile } from './live-refresh';
import { livePath, profileMessage, sessionEnded, signedOutMessage } from './session';

export function useLiveUpdates(): void {
    const queryClient = useQueryClient();
    const leaveSession = useLeaveSession();
    const router = useRouter();
    useEffect(() => {
        const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${livePath}`);
        const leave = () => {
            socket.close();
            void leaveSession();
        };
        socket.addEventListener('open', () => onLiveOpen(queryClient));
        socket.addEventListener('message', ({ data }) => {
            if (data === signedOutMessage) leave();
            else if (data === profileMessage) void refreshProfile(queryClient, router);
            else void onLiveMessage(queryClient, data);
        });
        socket.addEventListener('close', ({ code }) => code === sessionEnded && leave());
        return () => socket.close();
    }, [queryClient, leaveSession, router]);
}

export function useNow(snapshotAt: string): string {
    const [now, setNow] = useState(0);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    return new Date(Math.max(Date.parse(snapshotAt), now)).toISOString();
}
