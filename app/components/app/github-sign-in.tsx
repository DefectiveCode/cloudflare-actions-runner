import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { signInWithGitHub } from '~/lib/auth-client';
import { useNotifiedMutation } from '~/lib/notify';
import { cn } from '~/lib/utils';

export function GitHubSignIn({ callbackURL, failure, className }: { callbackURL?: string; failure?: string; className?: string }): ReactNode {
    const signIn = useNotifiedMutation({ mutationFn: () => signInWithGitHub(callbackURL) });
    const message = signIn.error?.message ?? failure;
    return (
        <>
            {message && (
                <p role="alert" className="text-destructive text-sm">
                    {message}
                </p>
            )}
            <Button variant="brand" className={cn('min-h-11', className)} disabled={signIn.isPending} onClick={() => signIn.mutate()}>
                <Icon name="github" size={16} />
                Sign in with GitHub
            </Button>
        </>
    );
}
