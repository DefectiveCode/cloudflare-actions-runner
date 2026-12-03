import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
import { Shell } from '~/components/app/shell';
import { Help } from '~/components/dashboard/job-field';
import { CreateAppForm } from '~/components/dashboard/setup-steps';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { redeemSetupCode, requestSetupCode } from '~/lib/auth';
import { signInWithGitHub } from '~/lib/auth-client';
import { claimSchema, setupCodeExample } from '~/lib/claim';
import { workerLogsUrl, workerName } from '~/lib/cloudflare';

function ClaimFrame({ description, children }: { description: ReactNode; children: ReactNode }): ReactNode {
    return (
        <Shell signedIn={false}>
            <div className="max-w-2xl pb-1">
                <h1 className="page-title">Claim this installation</h1>
                <p className="text-muted-foreground mt-2 text-sm">{description}</p>
            </div>
            <Card className="max-w-2xl py-5">
                <CardContent className="space-y-5 px-4 sm:px-5">{children}</CardContent>
            </Card>
        </Shell>
    );
}

function SetupCodeForm(): ReactNode {
    const router = useRouter();
    const submitCode = useServerFn(redeemSetupCode);
    const submitCodeRequest = useServerFn(requestSetupCode);
    const [error, setError] = useState<string>();
    const redeem = useMutation({
        mutationFn: async (code: string) => {
            await submitCode({ data: { code } });
            await router.invalidate();
        },
    });
    const request = useMutation({ mutationFn: () => submitCodeRequest() });

    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const parsed = claimSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
        setError(parsed.error?.issues[0].message);
        if (parsed.success) redeem.mutate(parsed.data.code);
    }

    return (
        <>
            <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                    <Button asChild className="min-h-11 w-full sm:w-auto">
                        <a href={workerLogsUrl(workerName)} target="_blank" rel="noopener">
                            Open Worker logs
                            <Icon name="arrow-up-right-from-square" size={12} />
                        </a>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={request.isPending}
                        className="min-h-11 w-full sm:w-auto"
                        onClick={() => request.mutate()}
                    >
                        Write a new code to the logs
                    </Button>
                </div>
                <p className="text-muted-foreground text-sm">
                    Look for a line starting with <code className="font-mono">Setup code:</code>
                </p>
                {request.error && (
                    <p role="alert" className="text-destructive text-sm">
                        {request.error.message}
                    </p>
                )}
                {request.isSuccess && (
                    <p role="status" className="text-success text-sm">
                        A new code was written to your Worker's logs.
                    </p>
                )}
            </div>
            <form noValidate onSubmit={submit} className="space-y-4 border-t pt-5">
                <Field
                    name="code"
                    label="Setup code"
                    hint={`Format: ${setupCodeExample}`}
                    error={error}
                    autoComplete="one-time-code"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="font-mono"
                />
                {redeem.error && (
                    <p role="alert" className="text-destructive text-sm">
                        {redeem.error.message}
                    </p>
                )}
                <Button type="submit" variant="brand" disabled={redeem.isPending} className="min-h-11 w-full sm:w-auto">
                    Continue
                </Button>
            </form>
        </>
    );
}

function FirstSignIn({ failure }: { failure: string | undefined }): ReactNode {
    const signIn = useMutation({ mutationFn: () => signInWithGitHub('/setup') });
    const message = signIn.error?.message ?? failure;
    return (
        <>
            <p className="text-sm">The first GitHub account to sign in from this browser becomes the admin.</p>
            {message && (
                <p role="alert" className="text-destructive text-sm">
                    {message}
                </p>
            )}
            <Button variant="brand" className="min-h-11" disabled={signIn.isPending} onClick={() => signIn.mutate()}>
                <Icon name="github" size={16} />
                Sign in with GitHub
            </Button>
        </>
    );
}

export function ClaimInstallation({ claiming, github, failure }: { claiming: boolean; github: boolean; failure?: string }): ReactNode {
    if (claiming) {
        return (
            <ClaimFrame
                description={
                    github
                        ? 'The GitHub App exists. Sign in with GitHub to finish claiming.'
                        : 'Create the GitHub App that runs your jobs and signs you in.'
                }
            >
                {github ? <FirstSignIn failure={failure} /> : <CreateAppForm organization="" label="Create GitHub App" />}
            </ClaimFrame>
        );
    }
    return (
        <ClaimFrame
            description={
                <>
                    This installation hasn't been claimed yet. To prove you own the Cloudflare account, paste the setup code your Worker wrote to its
                    logs.
                    <Help field="why a setup code is needed">
                        Only people with access to your Cloudflare account can read the Worker's logs, so someone who finds this URL can't claim it.
                    </Help>
                </>
            }
        >
            <SetupCodeForm />
        </ClaimFrame>
    );
}
