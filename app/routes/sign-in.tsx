import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { Field } from '~/components/app/field';
import { Brand, FooterLogo } from '~/components/app/shell';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { getGate, verifyMember } from '~/lib/auth';
import { authClient, authenticated, signInWithGitHub } from '~/lib/auth-client';
import { snapshotQuery } from '~/lib/snapshot';

const callbackErrors: Record<string, string> = {
    not_invited: 'Ask an admin of this installation for access.',
    github_already_linked: 'Your account already has a GitHub account linked.',
    account_already_linked_to_different_user: 'That GitHub account is already linked to another member.',
};

export const Route = createFileRoute('/sign-in')({
    validateSearch: z.object({ error: z.string().optional().catch(undefined) }),
    loader: () => getGate(),
    component: SignInGate,
});

function SignInGate(): ReactNode {
    return Route.useLoaderData().claimed ? <SignIn /> : <ClaimInstallation />;
}

function SignIn(): ReactNode {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { github } = Route.useLoaderData();
    const { error } = Route.useSearch();

    async function enter(): Promise<void> {
        queryClient.clear();
        const { member } = await verifyMember();
        const done = member.role !== 'admin' || (await queryClient.fetchQuery(snapshotQuery())).onboarding.firstJob === 'succeeded';
        await navigate({ to: done ? '/' : '/setup' });
    }

    const password = useMutation({
        mutationFn: async (form: HTMLFormElement) => {
            const values = new FormData(form);
            await authenticated(
                authClient.signIn.email({ email: String(values.get('email')), password: String(values.get('password')) }),
                'Wrong email or password.'
            );
            await enter();
        },
    });
    const social = useMutation({ mutationFn: signInWithGitHub });
    const failure =
        password.error?.message ?? social.error?.message ?? (error && (callbackErrors[error] ?? 'GitHub sign-in did not finish. Try again.'));

    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        password.mutate(event.currentTarget);
    }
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
                    {failure && (
                        <p role="alert" className="text-destructive text-sm">
                            {failure}
                        </p>
                    )}
                    {github && (
                        <>
                            <Button variant="brand" className="min-h-11 w-full" disabled={social.isPending} onClick={() => social.mutate()}>
                                <Icon name="github" size={16} />
                                Sign in with GitHub
                            </Button>
                            <p className="text-muted-foreground border-t pt-4 text-xs">Or sign in with your password.</p>
                        </>
                    )}
                    <form onSubmit={submit} className="space-y-4">
                        <Field name="email" type="email" label="Email" autoComplete="username" />
                        <Field name="password" type="password" label="Password" autoComplete="current-password" />
                        <Button type="submit" variant={github ? 'outline' : 'brand'} disabled={password.isPending} className="min-h-11 w-full">
                            Sign in
                        </Button>
                        <p className="text-muted-foreground text-xs">
                            Locked out? Set RESET_OWNER=true in Cloudflare and redeploy to remove every account and issue a new setup code.
                        </p>
                    </form>
                </CardContent>
            </Card>
            <FooterLogo />
        </main>
    );
}
