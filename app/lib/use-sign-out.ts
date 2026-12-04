import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { authClient, authenticated } from './auth-client';
import { signInPath } from './session';

export function useSignOut() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    return async (): Promise<void> => {
        await authenticated(authClient.signOut());
        await navigate({ to: signInPath });
        queryClient.clear();
    };
}
