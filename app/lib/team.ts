import { z } from 'zod';

export const roles = ['admin', 'viewer'] as const;

export type Role = (typeof roles)[number];

export const roleNames: Record<Role, string> = { admin: 'Admin', viewer: 'Viewer' };

export const roleOptions = roles.map((role) => [role, roleNames[role]] as const);

export type Member = Readonly<{
    id: string;
    sessionId: string;
    role: Role;
    name: string;
    image: string | null;
    timezone: string | null;
}>;

export type TeamMember = Readonly<{
    id: string;
    name: string;
    image: string | null;
    role: Role;
}>;

export type Invite = Readonly<{ githubId: string; login: string; image: string | null; role: Role }>;

export type MemberSignIn = Readonly<{ available: boolean; organization: string; enabled: boolean; role: Role }>;

export type Team = Readonly<{ members: TeamMember[]; invites: Invite[]; signIn: MemberSignIn }>;

export const teamStarted = (team: Team | undefined) =>
    team !== undefined && (team.members.length > 1 || team.invites.length > 0 || team.signIn.enabled);

export type TeamRefusal =
    'last_admin' | 'already_member' | 'unknown_user' | 'missing' | 'not_admin' | 'uninstalling' | 'not_organization' | 'permission_missing';

export const refusals: Record<TeamRefusal, string> = {
    last_admin: 'This is the last admin. Make someone else an admin first.',
    already_member: 'That GitHub account is already a member.',
    unknown_user: 'GitHub has no user with that username.',
    missing: 'That person is no longer a member.',
    not_admin: 'Only an admin can do that.',
    uninstalling: 'This installation is being uninstalled.',
    not_organization: 'The GitHub App belongs to a personal account, so there is no organization to check.',
    permission_missing: 'The GitHub App does not have the Members permission yet. Grant it on GitHub first.',
};

export const inviteSchema = z.object({
    login: z
        .string()
        .trim()
        .regex(/^[a-z\d](-?[a-z\d]){0,38}$/i, 'Enter a GitHub username.'),
    role: z.enum(roles),
});

export const memberSignInSchema = z.object({ enabled: z.boolean(), role: z.enum(roles) });

export const roleChangeSchema = z.object({ id: z.string(), role: z.enum(roles) });

export const memberSchema = z.object({ id: z.string() });

export const inviteIdSchema = z.object({ githubId: z.string() });
