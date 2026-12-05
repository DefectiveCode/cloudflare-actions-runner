import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { Shell } from '~/components/app/shell';
import { AppPermissions } from '~/components/dashboard/app-permissions';
import { HealthDetails } from '~/components/dashboard/health-details';
import { HealthSkeleton } from '~/components/dashboard/skeletons';
import { EmailFailures } from '~/components/email/email-failures';
import { useIsAdmin } from '~/lib/member';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/health')({
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: HealthPage,
    pendingComponent: () => (
        <Shell>
            <HealthSkeleton />
        </Shell>
    ),
});

function HealthPage(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    const admin = useIsAdmin();
    return (
        <Shell>
            <PageSection heading={<h1 className="page-title">Health</h1>}>
                <HealthDetails health={data.health} installation={data.installation} snapshotAt={data.snapshotAt} />
                <AppPermissions />
                {admin && <EmailFailures />}
            </PageSection>
        </Shell>
    );
}
