import type { ReactNode } from 'react';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { signedInMember } from '~/lib/auth';
import { useLiveUpdates } from '~/lib/live';
import { useDetectedTimezone } from '~/lib/use-timezone';

export const Route = createFileRoute('/_owner')({
    beforeLoad: signedInMember,
    component: Owner,
});

function Owner(): ReactNode {
    useLiveUpdates();
    useDetectedTimezone();
    return <Outlet />;
}
