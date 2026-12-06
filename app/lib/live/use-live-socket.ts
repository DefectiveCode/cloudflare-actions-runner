import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { WebSocket } from 'partysocket';
import { createLiveRefresh, type LivePolicy } from './client';
import { sessionEnded, signedOutMessage } from './protocol';

type Socket = { path: string; policy: LivePolicy; onSignedOut: () => unknown };

export function useLiveSocket({ path, policy, onSignedOut }: Socket): void {
    const client = useQueryClient();
    const router = useRouter();
    useEffect(() => {
        const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`);
        const live = createLiveRefresh(client, router, policy);
        const leave = () => {
            socket.close();
            void onSignedOut();
        };
        let opened = false;
        socket.addEventListener('open', () => {
            if (opened) live.reopened();
            opened = true;
        });
        socket.addEventListener('message', ({ data }) => (data === signedOutMessage ? leave() : void live.message(data)));
        socket.addEventListener('close', ({ code }) => code === sessionEnded && leave());
        return () => {
            live.dispose();
            socket.close();
        };
    }, [client, router, path, policy, onSignedOut]);
}
