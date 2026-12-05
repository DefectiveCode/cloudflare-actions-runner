import { createFileRoute, Outlet } from '@tanstack/react-router';
import { adminOnly } from '~/lib/member';

export const Route = createFileRoute('/_owner/playground')({ ssr: false, beforeLoad: adminOnly, component: Outlet });
