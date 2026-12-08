import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { authClient, authenticated } from '~/lib/auth-client';
import { useNotifiedMutation } from '~/lib/notify';

export function SignOutOthers(): ReactNode {
    const revoke = useNotifiedMutation({
        mutationFn: () => authenticated(authClient.revokeOtherSessions()),
        success: 'Your other sessions are signed out.',
    });
    return (
        <Button pending={revoke.isPending} pendingText="Signing out…" className="min-h-11" onClick={() => revoke.mutate()}>
            Sign out other sessions
        </Button>
    );
}
