import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { Brand, FooterLogo } from '~/components/app/shell';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { getGate } from '~/lib/auth';
import { signInWithGitHub } from '~/lib/auth-client';

const callbackErrors: Record<string, string> = {
    not_invited: 'Ask an admin of this installation for access.',
};

export const Route = createFileRoute('/sign-in')({
    validateSearch: z.object({ error: z.string().optional().catch(undefined) }),
    loader: () => getGate(),
    component: SignInGate,
});

function SignInGate(): ReactNode {
    const { claimed, claiming, github } = Route.useLoaderData();
    const { error } = Route.useSearch();
    const failure = error && (callbackErrors[error] ?? 'GitHub sign-in did not finish. Try again.');
    return claimed ? <SignIn failure={failure} /> : <ClaimInstallation claiming={claiming} github={github} failure={failure} />;
}

function SignIn({ failure }: { failure: string | undefined }): ReactNode {
    const signIn = useMutation({ mutationFn: () => signInWithGitHub() });
    const message = signIn.error?.message ?? failure;
    return (
        <main className="bg-night flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10 text-white">
            <Brand />
            <Card className="w-full max-w-sm gap-5">
                <CardHeader>
                    <CardTitle className="text-2xl">
                        <h1>Sign in</h1>
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    {message && (
                        <p role="alert" className="text-destructive text-sm">
                            {message}
                        </p>
                    )}
                    <Button variant="brand" className="min-h-11 w-full" disabled={signIn.isPending} onClick={() => signIn.mutate()}>
                        <Icon name="github" size={16} />
                        Sign in with GitHub
                    </Button>
                    <p className="text-muted-foreground text-xs">
                        Locked out? Set RESET_OWNER=true in Cloudflare and redeploy to remove every account and issue a new setup code.
                    </p>
                </CardContent>
            </Card>
            <FooterLogo />
        </main>
    );
}
