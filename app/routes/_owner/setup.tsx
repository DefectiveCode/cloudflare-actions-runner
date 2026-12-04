import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { SetupWizard } from '~/components/dashboard/setup-wizard';
import { adminOnly } from '~/lib/member';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/setup')({
    beforeLoad: adminOnly,
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: Setup,
});

function Setup(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return (
        <Shell>
            <SetupWizard snapshot={data} />
        </Shell>
    );
}
