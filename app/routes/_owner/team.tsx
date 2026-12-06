import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { SectionCard } from '~/components/app/section-card';
import { Shell } from '~/components/app/shell';
import { InviteForm, Invites, Members } from '~/components/dashboard/team';
import { registeredAppQuery } from '~/lib/auth';
import { adminOnly } from '~/lib/member';
import { teamQuery } from '~/lib/team-actions';

export const Route = createFileRoute('/_owner/team')({
    beforeLoad: adminOnly,
    loader: async ({ context }) => {
        await Promise.all([context.queryClient.ensureQueryData(teamQuery()), context.queryClient.ensureQueryData(registeredAppQuery())]);
    },
    component: TeamPage,
});

function TeamPage(): ReactNode {
    const { data } = useSuspenseQuery(teamQuery());
    const {
        data: { app },
    } = useSuspenseQuery(registeredAppQuery());
    return (
        <Shell>
            <PageSection heading={<h1 className="page-title">Team</h1>}>
                <SectionCard title="Invite someone">
                    <InviteForm app={app} />
                </SectionCard>
                <SectionCard title="Members">
                    <Members members={data.members} />
                </SectionCard>
                {data.invites.length > 0 && (
                    <SectionCard title="Pending invites">
                        <Invites invites={data.invites} />
                    </SectionCard>
                )}
            </PageSection>
        </Shell>
    );
}
