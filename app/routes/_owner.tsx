import type { ReactNode } from 'react';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { verifyOwner } from '~/lib/auth';
import { useLiveUpdates } from '~/lib/live';

export const Route = createFileRoute('/_owner')({ beforeLoad: () => verifyOwner(), component: Owner });

function Owner(): ReactNode {
    useLiveUpdates();
    return <Outlet />;
}
