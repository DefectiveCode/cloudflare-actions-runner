import { authClient, authenticated } from './auth-client';
import { useLeaveSession } from './leave-session';
import { useNotifiedMutation } from './notify';

export function useSignOut() {
    const leave = useLeaveSession();
    return useNotifiedMutation({
        mutationFn: async (): Promise<void> => {
            await authenticated(authClient.signOut());
            await leave();
        },
    }).mutate;
}
