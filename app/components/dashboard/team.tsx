import type { FormEvent, ReactNode } from 'react';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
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
import { utc } from '~/lib/jobs';
import { inviteSchema, roleNames, roleOptions, roles, type Invite, type Role, type TeamMember } from '~/lib/team';
import { cancelInvite, changeMemberRole, inviteMember, removeTeamMember, teamQuery } from '~/lib/team-actions';

function useTeamMutation<T>(mutationFn: (data: T) => Promise<unknown>) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn, onSettled: () => queryClient.invalidateQueries({ queryKey: teamQuery().queryKey }) });
}

function Failure({ error }: { error: Error | null }): ReactNode {
    return error ? (
        <p role="alert" className="text-destructive text-sm">
            {error.message}
        </p>
    ) : null;
}

function Person({ name, image, detail }: { name: string; image: string | null; detail: string | null }): ReactNode {
    return (
        <div className="flex items-center gap-2.5">
            {image ? <img src={image} alt="" width={28} height={28} className="size-7 rounded-full" /> : <Icon name="circle-user" size={28} />}
            <div>
                <p className="font-medium">{name}</p>
                {detail && <p className="text-muted-foreground text-xs">{detail}</p>}
            </div>
        </div>
    );
}

export function InviteForm(): ReactNode {
    const submit = useServerFn(inviteMember);
    const [role, setRole] = useState<Role>('viewer');
    const [error, setError] = useState<string>();
    const invite = useTeamMutation(async (form: HTMLFormElement) => {
        const parsed = inviteSchema.safeParse({ login: new FormData(form).get('login'), role });
        setError(parsed.error?.issues[0].message);
        if (!parsed.success) return;
        await submit({ data: parsed.data });
        form.reset();
    });

    function send(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        invite.mutate(event.currentTarget);
    }

    return (
        <form noValidate onSubmit={send} className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
                <Field name="login" label="GitHub username" error={error} autoCapitalize="none" spellCheck={false} className="w-64 font-mono" />
                <Segmented label="Role" value={role} options={roleOptions} onChange={setRole} />
                <Button type="submit" disabled={invite.isPending} className="min-h-11">
                    Invite
                </Button>
            </div>
            <Failure error={invite.error} />
            <p className="text-muted-foreground text-xs">
                They sign in with GitHub. The GitHub App is private, so only members of the organization that owns it can sign in with it. Viewers see
                everything and change nothing.
            </p>
        </form>
    );
}

function RemoveMember({ member }: { member: TeamMember }): ReactNode {
    const submit = useServerFn(removeTeamMember);
    const remove = useTeamMutation(() => submit({ data: { id: member.id } }));
    return (
        <AlertDialog onOpenChange={() => remove.reset()}>
            <AlertDialogTrigger asChild>
                <Button variant="ghost" className="min-h-10" aria-label={`Remove ${member.name}`}>
                    Remove
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <header className="space-y-1.5">
                    <AlertDialogTitle className="text-2xl leading-tight">Remove {member.name}?</AlertDialogTitle>
                    <AlertDialogDescription>They are signed out everywhere and need a new invite to come back.</AlertDialogDescription>
                </header>
                <Failure error={remove.error} />
                <div className="flex flex-wrap justify-end gap-2">
                    <AlertDialogCancel asChild>
                        <Button variant="ghost" className="min-h-11">
                            Cancel
                        </Button>
                    </AlertDialogCancel>
                    <Button variant="destructive" disabled={remove.isPending} className="min-h-11" onClick={() => remove.mutate(undefined)}>
                        Remove
                    </Button>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}

function MemberRow({ member }: { member: TeamMember }): ReactNode {
    const submit = useServerFn(changeMemberRole);
    const change = useTeamMutation((role: Role) => submit({ data: { id: member.id, role } }));
    return (
        <TableRow>
            <TableCell>
                <Person name={member.name} image={member.image} detail={member.github ? 'GitHub' : member.email} />
            </TableCell>
            <TableCell>
                <Select value={member.role} onValueChange={(role) => change.mutate(role as Role)}>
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
                <Failure error={change.error} />
            </TableCell>
            <TableCell>{member.lastSeenAt ? utc(member.lastSeenAt) : 'Never'}</TableCell>
            <TableCell className="text-right">
                <RemoveMember member={member} />
            </TableCell>
        </TableRow>
    );
}

export function Members({ members }: { members: readonly TeamMember[] }): ReactNode {
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {members.map((member) => (
                    <MemberRow key={member.id} member={member} />
                ))}
            </TableBody>
        </Table>
    );
}

function InviteRow({ invite }: { invite: Invite }): ReactNode {
    const submit = useServerFn(cancelInvite);
    const cancel = useTeamMutation(() => submit({ data: { githubId: invite.githubId } }));
    return (
        <TableRow>
            <TableCell>
                <Person name={invite.login} image={invite.image} detail={null} />
            </TableCell>
            <TableCell>{roleNames[invite.role]}</TableCell>
            <TableCell className="text-right">
                <Failure error={cancel.error} />
                <Button
                    variant="ghost"
                    className="min-h-10"
                    aria-label={`Cancel the invite for ${invite.login}`}
                    disabled={cancel.isPending}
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
