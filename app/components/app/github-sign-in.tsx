import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { signInWithGitHub } from '~/lib/auth-client';
import { useNotifiedMutation } from '~/lib/notify';
import { useRedirectLatch } from '~/lib/use-redirect-latch';
import { cn } from '~/lib/utils';

export function GitHubSignIn({ callbackURL, failure, className }: { callbackURL?: string; failure?: string; className?: string }): ReactNode {
    const [redirecting, latch] = useRedirectLatch();
    const signIn = useNotifiedMutation({ mutationFn: () => signInWithGitHub(callbackURL), onSuccess: latch, inlineError: true });
    const message = signIn.error?.message ?? failure;
    return (
        <>
            {message && (
                <p role="alert" className="text-destructive text-sm">
                    {message}
                </p>
            )}
            <Button
                variant="brand"
                className={cn('min-h-11', className)}
                pending={signIn.isPending || redirecting}
                pendingText="Redirecting…"
                onClick={() => signIn.mutate()}
            >
                <Icon name="github" size={16} />
                Sign in with GitHub
            </Button>
        </>
    );
}
