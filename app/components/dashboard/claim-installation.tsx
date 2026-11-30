import { useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { Shell } from '~/components/app/shell';
import { Help } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { claimSchema, minimumPassword, setupCodeExample } from '~/lib/claim';
import { workerLogsUrl, workerName } from '~/lib/cloudflare';
import { saveOnboarding } from '~/lib/onboarding';
import { snapshotQuery } from '~/lib/snapshot';
import { cn } from '~/lib/utils';
import type { Onboarding } from '~/lib/onboarding';

type Name = keyof typeof claimSchema.shape;

function Field({
    name,
    label,
    hint,
    error,
    className,
    ...props
}: { name: Name; label: string; hint?: string; error?: string } & ComponentProps<'input'>): ReactNode {
    const described = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ');
    return (
        <div className="space-y-1.5">
            <Label htmlFor={name}>{label}</Label>
            <Input
                id={name}
                name={name}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={described || undefined}
                className={cn('h-11', className)}
                {...props}
            />
            {hint && (
                <p id={`${name}-hint`} className="text-muted-foreground text-xs">
                    {hint}
                </p>
            )}
            {error && (
                <p id={`${name}-error`} role="alert" className="text-destructive text-sm">
                    {error}
                </p>
            )}
        </div>
    );
}

export function ClaimInstallation({ onboarding }: { onboarding: Onboarding }): ReactNode {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const [errors, setErrors] = useState<Partial<Record<Name, string[]>>>({});

    function markClaimed(): Promise<void> {
        saveOnboarding({ ...onboarding, claimed: true });
        return queryClient.invalidateQueries({ queryKey: snapshotQuery().queryKey });
    }

    async function claim(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        const parsed = claimSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
        if (!parsed.success) {
            setErrors(z.flattenError(parsed.error).fieldErrors);
            return;
        }
        await navigate({ to: '/setup' });
        await markClaimed();
    }

    return (
        <Shell signedIn={false}>
            <div className="max-w-2xl pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Claim this installation</h1>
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
                        <Button asChild className="min-h-11 w-full sm:w-auto">
                            <a href={workerLogsUrl(workerName)} target="_blank" rel="noopener">
                                Open Worker logs
                                <Icon name="arrow-up-right-from-square" size={12} />
                            </a>
                        </Button>
                        <p className="text-muted-foreground text-sm">
                            Look for a line starting with <code className="font-mono">Setup code:</code>
                        </p>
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
                        <Button type="submit" variant="brand" className="min-h-11 w-full sm:w-auto">
                            Claim installation
                        </Button>
                    </form>
                </CardContent>
            </Card>
            <p className="text-muted-foreground max-w-2xl text-xs">
                Lost your password? Set <code className="font-mono">RESET_OWNER=true</code> in the Worker's variables and redeploy to get a new setup
                code.
            </p>
            <Button variant="ghost" className="text-muted-foreground min-h-11" onClick={markClaimed}>
                Preview: claimed
            </Button>
        </Shell>
    );
}
