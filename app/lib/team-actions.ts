import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { requireAdmin } from './auth';
import { liveKeys } from './live/keys';
import { inviteIdSchema, inviteSchema, memberSchema, memberSignInSchema, refusals, roleChangeSchema, type Team, type TeamRefusal } from './team';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

const coordinator = () => installation(env as unknown as Env);

function accept(refusal: TeamRefusal | null): void {
    if (!refusal) return;
    setResponseStatus(refusal === 'not_admin' ? 403 : 409);
    throw new Error(refusals[refusal]);
}

export const getTeam = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<Team> => {
        return await coordinator().team();
    });

export const teamQuery = () => queryOptions({ queryKey: liveKeys.team, queryFn: () => getTeam() });

export const inviteMember = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(inviteSchema)
    .handler(async ({ data, context }) => accept(await coordinator().invite(context.member.sessionId, data.login, data.role)));

export const cancelInvite = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(inviteIdSchema)
    .handler(async ({ data, context }) => accept(await coordinator().cancelInvite(context.member.sessionId, data.githubId)));

export const changeMemberRole = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(roleChangeSchema)
    .handler(async ({ data, context }) => accept(await coordinator().changeRole(context.member.sessionId, data.id, data.role)));

export const removeTeamMember = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(memberSchema)
    .handler(async ({ data, context }) => accept(await coordinator().removeMember(context.member.sessionId, data.id)));

export const saveMemberSignIn = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(memberSignInSchema)
    .handler(async ({ data, context }) => accept(await coordinator().saveMemberSignIn(context.member.sessionId, data.enabled, data.role)));
