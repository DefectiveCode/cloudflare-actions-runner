import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '~/components/ui/button';
import { authClient, authenticated } from '~/lib/auth-client';

export function SignOutOthers(): ReactNode {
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
