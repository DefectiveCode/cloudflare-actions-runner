import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { SettingsHeader } from '~/components/app/settings-header';
import { Shell } from '~/components/app/shell';
import { HealthSkeleton } from '~/components/dashboard/skeletons';
import { SystemHealth } from '~/components/dashboard/system-health';
import { adminOnly } from '~/lib/member';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/settings/health')({
    beforeLoad: adminOnly,
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: SystemHealthPage,
    pendingComponent: () => (
        <Shell>
            <HealthSkeleton />
        </Shell>
    ),
});

function SystemHealthPage(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return (
        <Shell>
            <PageSection heading={<SettingsHeader />}>
                <SystemHealth snapshot={data} />
            </PageSection>
        </Shell>
    );
}
