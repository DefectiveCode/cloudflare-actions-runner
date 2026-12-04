import { useEffect } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMember } from './member';
import { saveTimezone } from './timezone';

export async function refreshProfile(client: QueryClient, router: { invalidate: () => Promise<void> }) {
    await client.invalidateQueries();
    await router.invalidate();
}

export function useSaveTimezone() {
    const save = useServerFn(saveTimezone);
    const queryClient = useQueryClient();
    const router = useRouter();
    return useMutation({
        mutationFn: (data: { timezone: string; detected: boolean }) => save({ data }),
        onSuccess: () => refreshProfile(queryClient, router),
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
