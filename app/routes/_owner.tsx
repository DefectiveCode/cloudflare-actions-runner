import type { ReactNode } from 'react';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { signedInMember } from '~/lib/auth';
import { useLiveUpdates } from '~/lib/use-live-updates';
import { limitsQuery } from '~/lib/snapshot';
import { useDetectedTimezone } from '~/lib/use-timezone';

export const Route = createFileRoute('/_owner')({
    beforeLoad: signedInMember,
    loader: ({ context }) => context.queryClient.ensureQueryData(limitsQuery()),
    component: Owner,
});

function Owner(): ReactNode {
    useLiveUpdates();
    useDetectedTimezone();
    return <Outlet />;
}
