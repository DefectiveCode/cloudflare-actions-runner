import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { UninstallDialog } from '~/components/dashboard/uninstall-dialog';
import { UninstallSteps } from '~/components/dashboard/uninstall-steps';
import { SectionCard } from '~/components/app/section-card';
import { getRegisteredApp, verifyOwner } from '~/lib/auth';
import type { Uninstalled } from '~/server/coordinator';

export const Route = createFileRoute('/uninstall')({ beforeLoad: () => verifyOwner(), loader: () => getRegisteredApp(), component: Uninstall });

const drain = [
    'Stops starting new runners.',
    'Stops every runner container. Jobs that are still running fail.',
    'Removes runner registrations still listed on GitHub.',
    'Uninstalls the GitHub App from your organization.',
    'Erases everything stored by this installation, including job history, and signs you out.',
];

function Uninstall(): ReactNode {
    const { app } = Route.useLoaderData();
    const [uninstalled, setUninstalled] = useState<Uninstalled>();
    if (uninstalled) {
        return (
            <Shell signedIn={false}>
                <div className="max-w-2xl space-y-4">
                    <div className="pb-1">
                        <h1 className="text-4xl font-semibold tracking-tight">Finish uninstalling</h1>
                        <p role="status" className="text-muted-foreground mt-2 text-sm">
                            This installation's data is erased and you are signed out. Keep this page open until you finish: it cannot be shown again.
                        </p>
                    </div>
                    <UninstallSteps app={uninstalled.app} />
                </div>
            </Shell>
        );
    }
    return (
        <Shell>
            <div className="max-w-2xl space-y-4">
                <div className="pb-1">
                    <h1 className="text-4xl font-semibold tracking-tight">Uninstall</h1>
                    <p className="text-muted-foreground mt-2 text-sm">This cannot be undone. Read the steps you finish by hand before you start.</p>
                </div>
                <SectionCard title="What uninstalling does">
                    <ol className="list-decimal space-y-2 ps-5 text-sm">
                        {drain.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ol>
                </SectionCard>
                <h2 className="pt-2 text-2xl font-semibold tracking-tight">Then finish by hand</h2>
                <UninstallSteps app={app} />
                <UninstallDialog onUninstalled={setUninstalled} />
            </div>
        </Shell>
    );
}
