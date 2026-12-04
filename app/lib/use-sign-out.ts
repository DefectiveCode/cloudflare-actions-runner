import { authClient, authenticated } from './auth-client';
import { useLeaveSession } from './leave-session';

export function useSignOut() {
    const leave = useLeaveSession();
    return async (): Promise<void> => {
        await authenticated(authClient.signOut());
        await leave();
    };
}
