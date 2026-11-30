import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { SetupWizard } from '~/components/dashboard/setup-wizard';
import { limitsQuery } from '~/lib/settings';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/setup')({
    loader: async ({ context }) => {
        await Promise.all([context.queryClient.ensureQueryData(snapshotQuery()), context.queryClient.ensureQueryData(limitsQuery())]);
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
