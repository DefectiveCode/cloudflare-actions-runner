import type { FormEvent, ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Field } from '~/components/app/field';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { authClient, authenticated } from '~/lib/auth-client';
import { minimumPassword, newPassword } from '~/lib/claim';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

function AccountDialog({ title, description, open, onOpenChange, children }: Props & { title: string; description: string; children: ReactNode }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain">
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Account</p>
                    <DialogTitle className="text-2xl leading-tight">{title}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </header>
                {children}
            </DialogContent>
        </Dialog>
    );
}

function Outcome({ error, done }: { error: Error | null; done: string | false }): ReactNode {
    if (error) {
        return (
            <p role="alert" className="text-destructive text-sm">
                {error.message}
            </p>
        );
    }
    return done ? (
        <p role="status" className="text-success text-sm">
            {done}
        </p>
    ) : null;
}

function ChangePasswordForm(): ReactNode {
    const change = useMutation({
        mutationFn: async (form: HTMLFormElement) => {
            const values = Object.fromEntries(new FormData(form));
            const replacement = newPassword.safeParse(values.newPassword);
            if (!replacement.success) throw new Error(replacement.error.issues[0].message);
            await authenticated(authClient.changePassword({ currentPassword: String(values.currentPassword), newPassword: replacement.data }));
            form.reset();
        },
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        change.mutate(event.currentTarget);
    }

    return (
        <form onSubmit={submit} className="space-y-4">
            <Field name="currentPassword" type="password" label="Current password" autoComplete="current-password" />
            <Field
                name="newPassword"
                type="password"
                label="New password"
                hint={`At least ${minimumPassword} characters.`}
                autoComplete="new-password"
            />
            <Outcome error={change.error} done={change.isSuccess && 'Your password is changed.'} />
            <Button type="submit" disabled={change.isPending} className="min-h-11">
                Change password
            </Button>
        </form>
    );
}

export function ChangePasswordDialog(props: Props): ReactNode {
    return (
        <AccountDialog {...props} title="Change password" description="Used when you sign in with your email address.">
            <ChangePasswordForm />
        </AccountDialog>
    );
}

function SignOutOthersForm(): ReactNode {
    const revoke = useMutation({ mutationFn: () => authenticated(authClient.revokeOtherSessions()) });
    return (
        <div className="space-y-4">
            <Outcome error={revoke.error} done={revoke.isSuccess && 'Your other sessions are signed out.'} />
            <Button disabled={revoke.isPending} className="min-h-11" onClick={() => revoke.mutate()}>
                Sign out other sessions
            </Button>
        </div>
    );
}

export function SignOutOthersDialog(props: Props): ReactNode {
    return (
        <AccountDialog {...props} title="Sign out other sessions" description="Every other browser signed in as you has to sign in again.">
            <SignOutOthersForm />
        </AccountDialog>
    );
}
