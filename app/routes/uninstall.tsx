import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { UninstallDialog } from '~/components/dashboard/uninstall-dialog';
import { UninstallSteps } from '~/components/dashboard/uninstall-steps';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { verifyOwner } from '~/lib/auth';
import type { Uninstalled } from '~/server/coordinator';

export const Route = createFileRoute('/uninstall')({ beforeLoad: () => verifyOwner(), component: Uninstall });

const drain = [
    'Stops starting new runners.',
    'Stops every runner container. Jobs that are still running fail.',
    'Removes runner registrations still listed on GitHub.',
    'Uninstalls the GitHub App from your organization.',
    'Erases everything stored by this installation, including job history, and signs you out.',
];

function Uninstall(): ReactNode {
    const [uninstalled, setUninstalled] = useState<Uninstalled>();
    if (uninstalled) {
        return (
            <Shell signedIn={false}>
                <UninstallSteps app={uninstalled.app} />
            </Shell>
        );
    }
    return (
        <Shell>
            <div className="max-w-2xl pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Uninstall</h1>
                <p className="text-muted-foreground mt-2 text-sm">
                    This cannot be undone. When it finishes, this page lists what is left for you to delete.
                </p>
            </div>
            <Card className="max-w-2xl gap-4 py-5">
                <CardHeader className="px-4 sm:px-5">
                    <CardTitle className="text-xl">
                        <h2>What uninstalling does</h2>
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 px-4 sm:px-5">
                    <ol className="list-decimal space-y-2 ps-5 text-sm">
                        {drain.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ol>
                    <UninstallDialog onUninstalled={setUninstalled} />
                </CardContent>
            </Card>
        </Shell>
    );
}
