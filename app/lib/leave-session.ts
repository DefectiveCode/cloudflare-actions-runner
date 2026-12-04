import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { signInPath } from './session';

export function useLeaveSession() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    return useCallback(async (): Promise<void> => {
        await navigate({ to: signInPath });
        queryClient.clear();
    }, [navigate, queryClient]);
}
