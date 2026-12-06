import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { Shell } from '~/components/app/shell';
import { WorkflowBuilder } from '~/components/dashboard/workflow-builder';
import { Card } from '~/components/ui/card';

export const Route = createFileRoute('/_owner/builder')({
    component: Builder,
});

function Builder(): ReactNode {
    return (
        <Shell>
            <PageSection
                className="mx-auto w-full max-w-3xl"
                heading={
                    <div>
                        <h1 className="page-title">Workflow builder</h1>
                        <p className="text-muted-foreground mt-2 text-sm">
                            Pick a size, then copy the line into your workflow. Each job gets a new container of that size, removed when the job ends.
                        </p>
                    </div>
                }
            >
                <Card className="px-4 py-5 sm:px-5">
                    <WorkflowBuilder />
                </Card>
            </PageSection>
        </Shell>
    );
}
