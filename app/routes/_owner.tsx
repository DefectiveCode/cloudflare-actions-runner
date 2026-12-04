import type { ReactNode } from 'react';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { verifyMember } from '~/lib/auth';
import { useLiveUpdates } from '~/lib/live';
import { limitsQuery } from '~/lib/snapshot';
import { useDetectedTimezone } from '~/lib/use-timezone';

export const Route = createFileRoute('/_owner')({
    beforeLoad: () => verifyMember(),
    loader: ({ context }) => context.queryClient.ensureQueryData(limitsQuery()),
    component: Owner,
});

function Owner(): ReactNode {
    useLiveUpdates();
    useDetectedTimezone();
    return <Outlet />;
}
