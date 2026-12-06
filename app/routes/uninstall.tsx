import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { Shell } from '~/components/app/shell';
import { UninstallDialog } from '~/components/dashboard/uninstall-dialog';
import { UninstallSteps } from '~/components/dashboard/uninstall-steps';
import { SectionCard } from '~/components/app/section-card';
import { getRegisteredApp, signedInMember } from '~/lib/auth';
import { adminOnly } from '~/lib/member';
import type { Uninstalled } from '~/server/coordinator';

export const Route = createFileRoute('/uninstall')({
    beforeLoad: async ({ location }) => {
        const context = await signedInMember({ location });
        adminOnly({ context });
        return context;
    },
    loader: () => getRegisteredApp(),
    component: Uninstall,
});

const drain = [
    'Stops starting new runners.',
    'Stops every runner container. Jobs that are still running fail.',
    'Removes runner registrations still listed on GitHub.',
    'Uninstalls the GitHub App from your account or organization.',
    'Erases everything stored by this installation, including job history, and signs everyone out.',
];

function Uninstall(): ReactNode {
    const { app } = Route.useLoaderData();
    const [uninstalled, setUninstalled] = useState<Uninstalled>();
    if (uninstalled) {
        return (
            <Shell signedIn={false}>
                <PageSection
                    className="max-w-2xl"
                    heading={
                        <div>
                            <h1 className="page-title">Finish uninstalling</h1>
                            <p role="status" className="text-muted-foreground mt-2 text-sm">
                                This installation's data is erased and you are signed out. Keep this page open until you finish: it cannot be shown
                                again.
                            </p>
                        </div>
                    }
                >
                    <UninstallSteps app={uninstalled.app} />
                </PageSection>
            </Shell>
        );
    }
    return (
        <Shell>
            <div className="flex max-w-2xl flex-col gap-4 sm:gap-5">
                <PageSection
                    heading={
                        <div>
                            <h1 className="page-title">Uninstall</h1>
                            <p className="text-muted-foreground mt-2 text-sm">
                                This cannot be undone. Read the steps you finish by hand before you start.
                            </p>
                        </div>
                    }
                >
                    <SectionCard title="What uninstalling does">
                        <ol className="list-decimal space-y-2 ps-5 text-sm">
                            {drain.map((step) => (
                                <li key={step}>{step}</li>
                            ))}
                        </ol>
                    </SectionCard>
                </PageSection>
                <PageSection className="pt-2 sm:pt-3" heading={<h2 className="section-title">Then finish by hand</h2>}>
                    <UninstallSteps app={app} />
                    <div>
                        <UninstallDialog onUninstalled={setUninstalled} />
                    </div>
                </PageSection>
            </div>
        </Shell>
    );
}
