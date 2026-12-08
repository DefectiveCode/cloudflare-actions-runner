import type { FormEvent, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
import { FormFooter } from '~/components/app/form-footer';
import { SectionCard } from '~/components/app/section-card';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { reportHelp, reportNames, reportTypes, type EmailSettings, type Subscriptions } from '~/lib/email';
import { addressSchema, emailSettingsQuery, resendReportConfirmation, saveReportAddress, saveReportSubscriptions } from '~/lib/email-actions';
import { validatedForm } from '~/lib/form';
import { useNotifiedMutation } from '~/lib/notify';
import { useIsAdmin } from '~/lib/member';
import { cn } from '~/lib/utils';

function ConfirmationBadge({ verified }: { verified: boolean }): ReactNode {
    return (
        <Badge variant="secondary" className={cn('px-2.5 py-1', verified ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning')}>
            {verified ? 'Confirmed' : 'Waiting for confirmation'}
        </Badge>
    );
}

function Reports({ subscriptions }: { subscriptions: Subscriptions }): ReactNode {
    const admin = useIsAdmin();
    const queryClient = useQueryClient();
    const submit = useServerFn(saveReportSubscriptions);
    const mutation = useNotifiedMutation({
        mutationFn: (data: Subscriptions) => submit({ data }),
        success: 'Email preferences saved.',
        onSuccess: () => queryClient.invalidateQueries(emailSettingsQuery()),
    });
    const shown = mutation.isPending ? mutation.variables : subscriptions;
    return (
        <fieldset className="space-y-3">
            <legend className="sr-only">Emails to receive</legend>
            {reportTypes
                .filter((type) => admin || type !== 'upgrade')
                .map((type) => (
                    <label key={type} className="flex cursor-pointer items-start gap-3 text-sm">
                        <input
                            type="checkbox"
                            className="accent-primary mt-0.5 size-4 cursor-pointer"
                            checked={shown[type]}
                            disabled={mutation.isPending}
                            onChange={(event) => mutation.mutate({ ...subscriptions, [type]: event.target.checked })}
                        />
                        <span>
                            <span className="block font-medium">{reportNames[type]}</span>
                            <span className="text-muted-foreground block text-xs">{reportHelp[type]}</span>
                        </span>
                    </label>
                ))}
        </fieldset>
    );
}

export function ReportAddress({ settings }: { settings: EmailSettings }): ReactNode {
    const admin = useIsAdmin();
    const queryClient = useQueryClient();
    const submit = useServerFn(saveReportAddress);
    const send = useServerFn(resendReportConfirmation);
    const mutation = useNotifiedMutation({
        mutationFn: (data: { address: string }) => submit({ data }),
        success: 'Email address saved.',
        inlineError: true,
        onSettled: () => queryClient.invalidateQueries(emailSettingsQuery()),
    });
    const resend = useNotifiedMutation({
        mutationFn: () => send(),
        success: 'Confirmation email sent.',
        inlineError: true,
        onSettled: () => queryClient.invalidateQueries(emailSettingsQuery()),
    });
    function save(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const data = validatedForm(addressSchema, event.currentTarget);
        if (data) mutation.mutate(data);
    }
    const busy = mutation.isPending || resend.isPending;
    const waiting = settings.address && !settings.verified;
    return (
        <form
            onSubmit={save}
            onInput={(event) => {
                mutation.reset();
                resend.reset();
                (event.target as HTMLInputElement).setCustomValidity('');
            }}
            className="space-y-3"
        >
            <Field
                key={settings.address ?? settings.suggested}
                name="address"
                type="email"
                autoComplete="email"
                label="Email for reports"
                status={settings.address && <ConfirmationBadge verified={settings.verified} />}
                hint={
                    <>
                        Only used for the emails below, from this installation.
                        {waiting && settings.enabled && (
                            <span className="block">
                                We sent a link to {settings.address}.{' '}
                                <Button
                                    type="button"
                                    variant="link"
                                    className="h-auto p-0 text-xs underline"
                                    disabled={busy}
                                    pending={resend.isPending}
                                    onClick={() => resend.mutate()}
                                >
                                    Resend
                                </Button>
                            </span>
                        )}
                        {waiting && !settings.enabled && (
                            <span className="block">
                                {admin
                                    ? 'The test email includes your confirmation link.'
                                    : 'Once an admin turns email on, press Save again to get a confirmation link.'}
                            </span>
                        )}
                    </>
                }
                error={(mutation.error ?? resend.error)?.message}
                defaultValue={settings.address ?? settings.suggested ?? ''}
            />
            <FormFooter>
                <Button type="submit" className="min-h-11" disabled={busy} pending={mutation.isPending}>
                    Save
                </Button>
            </FormFooter>
        </form>
    );
}

export function ReportSettings(): ReactNode {
    const { data } = useQuery(emailSettingsQuery());
    if (!data) return null;
    return (
        <SectionCard title="Email reports">
            <ReportAddress settings={data} />
            {data.address && <Reports subscriptions={data.subscriptions} />}
        </SectionCard>
    );
}
