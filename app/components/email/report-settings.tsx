import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
import { FormFooter } from '~/components/app/form-footer';
import { SectionCard } from '~/components/app/section-card';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { reportHelp, reportNames, reportTypes, type EmailSettings, type Subscriptions } from '~/lib/email';
import { addressSchema, emailSettingsQuery, saveReportAddress, saveReportSubscriptions } from '~/lib/email-actions';
import { validatedForm } from '~/lib/form';
import { useIsAdmin } from '~/lib/member';
import { cn } from '~/lib/utils';

function AddressStatus({ verified, enabled }: EmailSettings): ReactNode {
    const admin = useIsAdmin();
    const pending = admin
        ? 'The test email includes your confirmation link.'
        : 'Once an admin turns email on, press Save again to get a confirmation link.';
    return (
        <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge
                variant="secondary"
                className={cn('px-2.5 py-1', verified ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning')}
            >
                {verified ? 'Confirmed' : 'Not confirmed'}
            </Badge>
            {!verified && (enabled ? 'Open the link in the confirmation email. Press Save again for a new one.' : pending)}
        </p>
    );
}

function Reports({ subscriptions }: { subscriptions: Subscriptions }): ReactNode {
    const admin = useIsAdmin();
    const queryClient = useQueryClient();
    const submit = useServerFn(saveReportSubscriptions);
    const mutation = useMutation({
        mutationFn: (data: Subscriptions) => submit({ data }),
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
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
        </fieldset>
    );
}

export function ReportAddress({ settings }: { settings: EmailSettings }): ReactNode {
    const queryClient = useQueryClient();
    const submit = useServerFn(saveReportAddress);
    const mutation = useMutation({
        mutationFn: (data: { address: string }) => submit({ data }),
        onSettled: () => queryClient.invalidateQueries(emailSettingsQuery()),
    });
    function save(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const data = validatedForm(addressSchema, event.currentTarget);
        if (data) mutation.mutate(data);
    }
    return (
        <>
            <form
                onSubmit={save}
                onInput={(event) => {
                    mutation.reset();
                    (event.target as HTMLInputElement).setCustomValidity('');
                }}
                className="max-w-sm space-y-3"
            >
                <Field
                    key={settings.address ?? settings.suggested}
                    name="address"
                    type="email"
                    autoComplete="email"
                    label="Email for reports"
                    hint="Only used for the emails below, from this installation."
                    error={mutation.error?.message}
                    defaultValue={settings.address ?? settings.suggested ?? ''}
                />
                <FormFooter status={mutation.isSuccess ? 'Saved.' : undefined}>
                    <Button type="submit" className="min-h-11" disabled={mutation.isPending}>
                        Save
                    </Button>
                </FormFooter>
            </form>
            {settings.address && <AddressStatus {...settings} />}
        </>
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
