import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { SetupGuide } from '~/components/dashboard/setup-guide';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/setup')({
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: Setup,
});

function Setup(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return (
        <Shell>
            <SetupGuide installation={data.installation} snapshotAt={data.snapshotAt} />
        </Shell>
    );
}
