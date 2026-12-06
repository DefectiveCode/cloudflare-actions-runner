import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { SettingsHeader } from '~/components/app/settings-header';
import { Shell } from '~/components/app/shell';
import { TeamSections } from '~/components/dashboard/team-sections';
import { registeredAppQuery } from '~/lib/auth';
import { adminOnly } from '~/lib/member';
import { teamQuery } from '~/lib/team-actions';

export const Route = createFileRoute('/_owner/settings/team')({
    beforeLoad: adminOnly,
    loader: async ({ context }) => {
        await Promise.all([context.queryClient.ensureQueryData(teamQuery()), context.queryClient.ensureQueryData(registeredAppQuery())]);
    },
    component: TeamSettingsPage,
});

function TeamSettingsPage(): ReactNode {
    return (
        <Shell>
            <PageSection heading={<SettingsHeader />}>
                <TeamSections />
            </PageSection>
        </Shell>
    );
}
