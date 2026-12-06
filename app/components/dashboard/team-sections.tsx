import type { ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { SectionCard } from '~/components/app/section-card';
import { MemberSignIn } from '~/components/dashboard/member-sign-in';
import { InviteForm, Invites, Members } from '~/components/dashboard/team';
import { registeredAppQuery } from '~/lib/auth';
import { teamQuery } from '~/lib/team-actions';

export function TeamSections(): ReactNode {
    const { data } = useSuspenseQuery(teamQuery());
    const {
        data: { app },
    } = useSuspenseQuery(registeredAppQuery());
    return (
        <>
            <SectionCard title="Invite someone">
                <InviteForm app={app} />
            </SectionCard>
            {data.signIn.available && (
                <SectionCard title="Sign in without an invite">
                    <MemberSignIn signIn={data.signIn} />
                </SectionCard>
            )}
            <SectionCard title="Members">
                <Members members={data.members} />
            </SectionCard>
            {data.invites.length > 0 && (
                <SectionCard title="Pending invites">
                    <Invites invites={data.invites} />
                </SectionCard>
            )}
        </>
    );
}
