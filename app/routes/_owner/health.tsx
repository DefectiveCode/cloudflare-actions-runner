import { createFileRoute, redirect } from '@tanstack/react-router';
import { adminOnly } from '~/lib/member';
import { pages } from '~/lib/pages';

export const Route = createFileRoute('/_owner/health')({
    beforeLoad: (options) => {
        adminOnly(options);
        throw redirect({ to: pages.health.to });
    },
});
