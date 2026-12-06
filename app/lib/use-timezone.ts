import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { refreshSession } from './live/client';
import { useNotifiedMutation } from './notify';
import { useMember } from './member';
import { saveTimezone } from './timezone';

export function useSaveTimezone() {
    const save = useServerFn(saveTimezone);
    const queryClient = useQueryClient();
    const router = useRouter();
    return useNotifiedMutation({
        mutationFn: (data: { timezone: string; detected: boolean }) => save({ data }),
        success: (_, { detected }) => (detected ? undefined : 'Time zone saved.'),
        onSuccess: () => refreshSession(queryClient, router),
    });
}

export function useDetectedTimezone() {
    const member = useMember();
    const { mutate } = useSaveTimezone();
    const missing = member !== undefined && member.timezone === null;
    useEffect(() => {
        if (missing) mutate({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, detected: true });
    }, [missing, mutate]);
}
