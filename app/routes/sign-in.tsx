import type { FormEvent, ReactNode } from 'react';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Brand, FooterLogo, MockPill } from '~/components/app/shell';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/sign-in')({
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: SignInGate,
});

function SignInGate(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return data.onboarding.claimed ? <SignIn /> : <ClaimInstallation onboarding={data.onboarding} />;
}

function SignIn(): ReactNode {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    async function submit(event: FormEvent): Promise<void> {
        event.preventDefault();
        const { onboarding } = await queryClient.fetchQuery(snapshotQuery());
        await navigate({ to: onboarding.firstJob === 'succeeded' ? '/' : '/setup' });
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
                <CardContent>
                    <form onSubmit={submit} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="password">Password</Label>
                            <Input id="password" type="password" autoComplete="current-password" required className="h-11" />
                        </div>
                        <Button type="submit" variant="brand" className="min-h-11 w-full">
                            Sign in
                        </Button>
                        <p className="text-muted-foreground text-xs">
                            Forgot it? Set RESET_OWNER=true in Cloudflare and redeploy to issue a new setup code.
                        </p>
                    </form>
                </CardContent>
            </Card>
            <MockPill />
            <FooterLogo />
        </main>
    );
}
