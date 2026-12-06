import type { ReactNode } from 'react';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { signedInMember } from '~/lib/auth';
import { useLiveUpdates } from '~/lib/live';
import { limitsQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner')({
    beforeLoad: signedInMember,
    loader: ({ context }) => context.queryClient.ensureQueryData(limitsQuery()),
    component: Owner,
});

function Owner(): ReactNode {
    useLiveUpdates();
    return <Outlet />;
}
