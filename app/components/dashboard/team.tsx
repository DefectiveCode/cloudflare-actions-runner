import type { FormEvent, ReactNode } from 'react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
import { useTapToggle } from '~/components/dashboard/job-field';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { Person } from '~/components/app/person';
import { Segmented } from '~/components/app/segmented';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { inviteSchema, refusals, roleNames, roleOptions, roles, type Invite, type Role, type TeamMember } from '~/lib/team';
import { cancelInvite, changeMemberRole, inviteMember, removeTeamMember, teamQuery } from '~/lib/team-actions';
import { useNotifiedMutation } from '~/lib/notify';
import type { Uninstalled } from '~/server/coordinator';

function useTeamMutation<T, Data = void>(
    mutationFn: (data: T) => Promise<Data>,
    success: (data: Data, variables: T) => string | undefined,
    inlineError = false
) {
    const queryClient = useQueryClient();
    return useNotifiedMutation({
        mutationFn,
        success,
        inlineError,
        onSettled: () => queryClient.invalidateQueries({ queryKey: teamQuery().queryKey }),
    });
}

function Failure({ error }: { error: Error | null }): ReactNode {
    return error ? (
        <p role="alert" className="text-destructive text-sm">
            {error.message}
        </p>
    ) : null;
}

export function InviteForm({ app }: { app: Uninstalled['app'] }): ReactNode {
    const submit = useServerFn(inviteMember);
    const [role, setRole] = useState<Role>('viewer');
    const [error, setError] = useState<string>();
    const invite = useTeamMutation(
        async (form: HTMLFormElement) => {
            const parsed = inviteSchema.safeParse({ login: new FormData(form).get('login'), role });
            setError(parsed.error?.issues[0].message);
            if (!parsed.success) return undefined;
            await submit({ data: parsed.data });
            form.reset();
            return parsed.data.login;
        },
        (login) => (login ? `Invited ${login}.` : undefined),
        true
    );

    function send(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        invite.mutate(event.currentTarget);
    }

    return (
        <form noValidate onSubmit={send} className="space-y-3">
            <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <Field name="login" label="GitHub username" error={error} autoCapitalize="none" spellCheck={false} className="bg-card font-mono" />
                <div className="space-y-1.5">
                    <p aria-hidden="true" className="text-sm leading-none font-medium">
                        Role
                    </p>
                    <Segmented label="Role" value={role} options={roleOptions} onChange={setRole} className="h-11 *:grow" />
                </div>
                <Button type="submit" pending={invite.isPending} className="h-11 px-6 md:mt-5">
                    Invite
                </Button>
            </div>
            <Failure error={invite.error} />
            <div className="text-muted-foreground space-y-2 text-sm">
                {app?.personal ? (
                    <p>
                        Your GitHub App belongs to the personal account <strong>{app.owner}</strong>, so only that account can sign in. People you
                        invite cannot. To share this dashboard, the app must belong to an organization.
                    </p>
                ) : (
                    <p>
                        You can only invite members of the {app ? <strong>{app.owner}</strong> : 'owning'} organization on GitHub; nobody else can
                        sign in. They join the first time they sign in with GitHub.
                    </p>
                )}
                <ul className="space-y-1">
                    <li>
                        <strong className="text-foreground">Admin</strong> can change runner limits and setup, manage the team and uninstall.
                    </li>
                    <li>
                        <strong className="text-foreground">Viewer</strong> can see runs, jobs, costs and health, but cannot change anything.
                    </li>
                </ul>
            </div>
        </form>
    );
}

function Locked({ reason, children }: { reason: string; children: ReactNode }): ReactNode {
    const tap = useTapToggle();
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <span tabIndex={0} className="inline-flex cursor-not-allowed rounded-md *:pointer-events-none" {...tap.triggerProps}>
                    {children}
                </span>
            </TooltipTrigger>
            <TooltipContent>{reason}</TooltipContent>
        </Tooltip>
    );
}

function RemoveMember({ member }: { member: TeamMember }): ReactNode {
    const submit = useServerFn(removeTeamMember);
    const remove = useTeamMutation(
        () => submit({ data: { id: member.id } }),
        () => `Removed ${member.name}.`,
        true
    );
    return (
        <AlertDialog onOpenChange={() => remove.reset()}>
            <AlertDialogTrigger asChild>
                <Button variant="ghost" className="min-h-10" aria-label={`Remove ${member.name}`}>
                    Remove
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent onEscapeKeyDown={(event) => remove.isPending && event.preventDefault()}>
                <header className="space-y-1.5">
                    <AlertDialogTitle className="text-2xl leading-tight">Remove {member.name}?</AlertDialogTitle>
                    <AlertDialogDescription>They are signed out everywhere and need a new invite to come back.</AlertDialogDescription>
                </header>
                <Failure error={remove.error} />
                <div className="flex flex-wrap justify-end gap-2">
                    <AlertDialogCancel asChild>
                        <Button variant="ghost" disabled={remove.isPending} className="min-h-11">
                            Cancel
                        </Button>
                    </AlertDialogCancel>
                    <Button variant="destructive" pending={remove.isPending} className="min-h-11" onClick={() => remove.mutate(undefined)}>
                        Remove
                    </Button>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}

function RoleSelect({ member, disabled, onChange }: { member: TeamMember; disabled?: boolean; onChange?: (role: Role) => void }): ReactNode {
    return (
        <Select value={member.role} disabled={disabled} onValueChange={(role) => onChange?.(role as Role)}>
            <SelectTrigger aria-label={`Role of ${member.name}`}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {roles.map((role) => (
                    <SelectItem key={role} value={role}>
                        {roleNames[role]}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function MemberRow({ member, lastAdmin }: { member: TeamMember; lastAdmin: boolean }): ReactNode {
    const submit = useServerFn(changeMemberRole);
    const change = useTeamMutation(
        (role: Role) => submit({ data: { id: member.id, role } }),
        (_, role) => `${member.name} is now ${roleNames[role]}.`
    );
    return (
        <TableRow>
            <TableCell className="whitespace-normal max-sm:px-1">
                <Person name={member.name} image={member.image} />
            </TableCell>
            <TableCell className="max-sm:px-1">
                {lastAdmin ? (
                    <Locked reason={refusals.last_admin}>
                        <RoleSelect member={member} disabled />
                    </Locked>
                ) : (
                    <RoleSelect
                        member={change.isPending ? { ...member, role: change.variables } : member}
                        disabled={change.isPending}
                        onChange={change.mutate}
                    />
                )}
            </TableCell>
            <TableCell className="text-right max-sm:px-0">
                {lastAdmin ? (
                    <Locked reason={refusals.last_admin}>
                        <Button variant="ghost" className="min-h-10" aria-label={`Remove ${member.name}`} disabled>
                            Remove
                        </Button>
                    </Locked>
                ) : (
                    <RemoveMember member={member} />
                )}
            </TableCell>
        </TableRow>
    );
}

export function Members({ members }: { members: readonly TeamMember[] }): ReactNode {
    const admins = members.filter((member) => member.role === 'admin').length;
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {members.map((member) => (
                    <MemberRow key={member.id} member={member} lastAdmin={admins === 1 && member.role === 'admin'} />
                ))}
            </TableBody>
        </Table>
    );
}

function InviteRow({ invite }: { invite: Invite }): ReactNode {
    const submit = useServerFn(cancelInvite);
    const cancel = useTeamMutation(
        () => submit({ data: { githubId: invite.githubId } }),
        () => `Canceled the invite for ${invite.login}.`
    );
    return (
        <TableRow>
            <TableCell className="whitespace-normal max-sm:px-1">
                <Person name={invite.login} image={invite.image} />
            </TableCell>
            <TableCell className="max-sm:px-1">{roleNames[invite.role]}</TableCell>
            <TableCell className="text-right max-sm:px-1">
                <Button
                    variant="ghost"
                    className="min-h-10"
                    aria-label={`Cancel the invite for ${invite.login}`}
                    pending={cancel.isPending}
                    onClick={() => cancel.mutate(undefined)}
                >
                    Cancel invite
                </Button>
            </TableCell>
        </TableRow>
    );
}

export function Invites({ invites }: { invites: readonly Invite[] }): ReactNode {
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>GitHub account</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {invites.map((invite) => (
                    <InviteRow key={invite.githubId} invite={invite} />
                ))}
            </TableBody>
        </Table>
    );
}
