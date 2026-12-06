import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useNotifiedMutation } from '~/lib/notify';
import { PageSection } from '~/components/app/page-section';
import { Field } from '~/components/app/field';
import { GitHubSignIn } from '~/components/app/github-sign-in';
import { Shell } from '~/components/app/shell';
import { CreateAppForm } from '~/components/dashboard/create-app-form';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { redeemSetupCode, requestSetupCode } from '~/lib/auth';
import { claimSchema, setupCodeExample } from '~/lib/claim';
import { workerLogsUrl, workerName } from '~/lib/cloudflare';

function ClaimFrame({ description, children }: { description: ReactNode; children: ReactNode }): ReactNode {
    return (
        <Shell signedIn={false}>
            <PageSection
                className="max-w-2xl"
                heading={
                    <div>
                        <h1 className="page-title">Claim this installation</h1>
                        <p className="text-muted-foreground mt-2 text-sm">{description}</p>
                    </div>
                }
            >
                <Card>
                    <CardContent className="space-y-5">{children}</CardContent>
                </Card>
            </PageSection>
        </Shell>
    );
}

function SetupCodeForm(): ReactNode {
    const router = useRouter();
    const submitCode = useServerFn(redeemSetupCode);
    const submitCodeRequest = useServerFn(requestSetupCode);
    const [error, setError] = useState<string>();
    const redeem = useNotifiedMutation({
        mutationFn: async (code: string) => {
            await submitCode({ data: { code } });
            await router.invalidate();
        },
    });
    const request = useNotifiedMutation({ mutationFn: () => submitCodeRequest(), success: 'A new setup code was written to the Worker’s logs.' });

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
                    help="Proves you control this Cloudflare account: your Worker writes it to its logs. A code expires after 24 hours, and once you enter it you have up to 30 minutes to finish claiming."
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

export function ClaimInstallation({ claim, failure }: { claim: { github: boolean } | null; failure?: string }): ReactNode {
    if (claim) {
        return (
            <ClaimFrame
                description={
                    claim.github
                        ? 'The GitHub App exists. Sign in with GitHub to finish claiming.'
                        : 'Create the GitHub App that runs your jobs and signs you in.'
                }
            >
                {claim.github ? (
                    <>
                        <p className="text-sm">The first GitHub account to sign in from this browser becomes the admin.</p>
                        <GitHubSignIn callbackURL="/setup" failure={failure} />
                    </>
                ) : (
                    <CreateAppForm organization="" label="Create GitHub App" />
                )}
            </ClaimFrame>
        );
    }
    return (
        <ClaimFrame description="This installation hasn't been claimed yet. To prove you own the Cloudflare account, paste the setup code your Worker wrote to its logs.">
            <SetupCodeForm />
        </ClaimFrame>
    );
}
