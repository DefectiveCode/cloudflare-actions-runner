import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { WorkflowBuilder } from '~/components/dashboard/workflow-builder';
import { Card } from '~/components/ui/card';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/builder')({
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: Builder,
});

function Builder(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return (
        <Shell>
            <div className="max-w-3xl space-y-4">
                <h1 className="page-title">Workflow builder</h1>
                <Card className="px-4 py-5 sm:px-5">
                    <WorkflowBuilder repositories={data.installation.repositories} />
                </Card>
            </div>
        </Shell>
    );
}
