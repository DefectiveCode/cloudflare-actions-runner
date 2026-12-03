import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { authClient, authenticated } from '~/lib/auth-client';

function SignOutOthersForm(): ReactNode {
    const revoke = useMutation({ mutationFn: () => authenticated(authClient.revokeOtherSessions()) });
    return (
        <div className="space-y-4">
            {revoke.error && (
                <p role="alert" className="text-destructive text-sm">
                    {revoke.error.message}
                </p>
            )}
            {revoke.isSuccess && (
                <p role="status" className="text-success text-sm">
                    Your other sessions are signed out.
                </p>
            )}
            <Button disabled={revoke.isPending} className="min-h-11" onClick={() => revoke.mutate()}>
                Sign out other sessions
            </Button>
        </div>
    );
}

export function SignOutOthersDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): ReactNode {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain">
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Account</p>
                    <DialogTitle className="text-2xl leading-tight">Sign out other sessions</DialogTitle>
                    <DialogDescription>Every other browser signed in as you has to sign in again.</DialogDescription>
                </header>
                <SignOutOthersForm />
            </DialogContent>
        </Dialog>
    );
}
