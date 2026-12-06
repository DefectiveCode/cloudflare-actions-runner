import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { GitHubSignIn } from '~/components/app/github-sign-in';
import { Brand, FooterLogo } from '~/components/app/shell';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { getGate } from '~/lib/auth';
import { returnPath } from '~/lib/session';

const callbackErrors: Record<string, string> = {
    not_invited: 'Ask an admin of this installation for access.',
};

export const Route = createFileRoute('/sign-in')({
    validateSearch: z.object({ error: z.string().optional().catch(undefined), redirect: z.string().optional().catch(undefined) }),
    loader: () => getGate(),
    component: SignInGate,
});

function SignInGate(): ReactNode {
    const { claimed, claim } = Route.useLoaderData();
    const { error, redirect } = Route.useSearch();
    const failure = error && (callbackErrors[error] ?? 'GitHub sign-in did not finish. Try again.');
    return claimed ? (
        <SignIn failure={failure} callbackURL={redirect && returnPath(redirect)} />
    ) : (
        <ClaimInstallation claim={claim} failure={failure} />
    );
}

function SignIn({ failure, callbackURL }: { failure: string | undefined; callbackURL: string | undefined }): ReactNode {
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
                    <GitHubSignIn callbackURL={callbackURL} failure={failure} className="w-full" />
                    <p className="text-muted-foreground text-xs">
                        Locked out? Set RESET_OWNER=true in Cloudflare and redeploy to remove every account and issue a new setup code.
                    </p>
                </CardContent>
            </Card>
            <FooterLogo />
        </main>
    );
}
