import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { Field } from '~/components/app/field';
import { Shell } from '~/components/app/shell';
import { Help } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { requestSetupCode } from '~/lib/auth';
import { authClient, authenticated } from '~/lib/auth-client';
import { claimSchema, minimumPassword, setupCodeExample } from '~/lib/claim';
import { workerLogsUrl, workerName } from '~/lib/cloudflare';
import { cn } from '~/lib/utils';

type Name = keyof typeof claimSchema.shape;

export function ClaimInstallation(): ReactNode {
    const navigate = useNavigate();
    const [errors, setErrors] = useState<Partial<Record<Name, string[]>>>({});

    const [failure, setFailure] = useState<string>();
    const [pending, setPending] = useState(false);

    const submitCodeRequest = useServerFn(requestSetupCode);
    const [notice, setNotice] = useState<{ role: 'status' | 'alert'; message: string }>();
    const [requesting, setRequesting] = useState(false);

    function writeNewCode(): void {
        setNotice(undefined);
        setRequesting(true);
        void submitCodeRequest()
            .then(
                () => setNotice({ role: 'status', message: "A new code was written to your Worker's logs." }),
                (error: Error) => setNotice({ role: 'alert', message: error.message })
            )
            .then(() => setRequesting(false));
    }

    function claim(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const parsed = claimSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
        if (!parsed.success) {
            setErrors(z.flattenError(parsed.error).fieldErrors);
            return;
        }
        setErrors({});
        setFailure(undefined);
        setPending(true);
        const { code, email, password } = parsed.data;
        const account = { name: email.split('@')[0], email, password, setupCode: code };
        void authenticated(authClient.signUp.email(account)).then(
            () => navigate({ to: '/setup' }),
            (error: Error) => {
                setFailure(error.message);
                setPending(false);
            }
        );
    }

    return (
        <Shell signedIn={false}>
            <div className="max-w-2xl pb-1">
                <h1 className="page-title">Claim this installation</h1>
                <p className="text-muted-foreground mt-2 text-sm">
                    This installation hasn't been claimed yet. To prove you own the Cloudflare account, paste the setup code your Worker wrote to its
                    logs.
                    <Help field="why a setup code is needed">
                        Only people with access to your Cloudflare account can read the Worker's logs, so someone who finds this URL can't claim it.
                    </Help>
                </p>
            </div>
            <Card className="max-w-2xl py-5">
                <CardContent className="space-y-5 px-4 sm:px-5">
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
                                disabled={requesting}
                                className="min-h-11 w-full sm:w-auto"
                                onClick={writeNewCode}
                            >
                                Write a new code to the logs
                            </Button>
                        </div>
                        <p className="text-muted-foreground text-sm">
                            Look for a line starting with <code className="font-mono">Setup code:</code>
                        </p>
                        {notice && (
                            <p role={notice.role} className={cn('text-sm', notice.role === 'alert' ? 'text-destructive' : 'text-success')}>
                                {notice.message}
                            </p>
                        )}
                    </div>
                    <form noValidate onSubmit={claim} className="space-y-4 border-t pt-5">
                        <Field
                            name="code"
                            label="Setup code"
                            hint={`Format: ${setupCodeExample}`}
                            error={errors.code?.[0]}
                            autoComplete="one-time-code"
                            autoCapitalize="characters"
                            spellCheck={false}
                            className="font-mono"
                        />
                        <Field name="email" type="email" label="Email" error={errors.email?.[0]} autoComplete="username" />
                        <Field
                            name="password"
                            type="password"
                            label="Choose a password"
                            hint={`At least ${minimumPassword} characters.`}
                            error={errors.password?.[0]}
                            autoComplete="new-password"
                        />
                        <Field
                            name="confirmation"
                            type="password"
                            label="Confirm password"
                            error={errors.confirmation?.[0]}
                            autoComplete="new-password"
                        />
                        {failure && (
                            <p role="alert" className="text-destructive text-sm">
                                {failure}
                            </p>
                        )}
                        <Button type="submit" variant="brand" disabled={pending} className="min-h-11 w-full sm:w-auto">
                            Claim installation
                        </Button>
                    </form>
                </CardContent>
            </Card>
            <p className="text-muted-foreground max-w-2xl text-xs">
                Locked out later? Set <code className="font-mono">RESET_OWNER=true</code> in the Worker's variables and redeploy to get a new setup
                code.
            </p>
        </Shell>
    );
}
