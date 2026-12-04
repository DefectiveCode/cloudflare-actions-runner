import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CodeBlock } from '~/components/app/code-block';
import { Field } from '~/components/app/field';
import { GitHubLink } from '~/components/app/github-link';
import { SectionCard } from '~/components/app/section-card';
import { TimezonePicker } from '~/components/app/timezone-picker';
import { WarningCard } from '~/components/dashboard/notice';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { emailSendingDashboardUrl } from '~/lib/cloudflare';
import { useDates } from '~/lib/dates';
import { emailPaths, reportNames, reportTypes, sendHour, type EmailSettings } from '~/lib/email';
import { emailSettingsQuery, saveEmailSender, sendTestEmail, senderSchema } from '~/lib/email-actions';
import { validatedForm } from '~/lib/form';
import { cn } from '~/lib/utils';

const binding = '"send_email": [{ "name": "EMAIL" }],';

function Missing(): ReactNode {
    return (
        <>
            <p className="text-sm">
                Email is optional and this Worker is not set up to send it. After onboarding a sending domain as below, add this line to{' '}
                <code className="font-mono">wrangler.jsonc</code> in your copy of the repository and deploy again.
            </p>
            <CodeBlock code={binding} lang="yaml" title="wrangler.jsonc" />
        </>
    );
}

function Onboarding(): ReactNode {
    return (
        <div className="text-muted-foreground space-y-2 text-sm">
            <p>
                Onboard a sending domain in Cloudflare under <GitHubLink href={emailSendingDashboardUrl}>Email Service, Email Sending</GitHubLink>.
                The domain must use Cloudflare DNS. A dedicated subdomain such as <code className="font-mono">runners.example.com</code> is
                recommended.
            </p>
            <WarningCard role="status">
                On a domain with no DMARC record, Cloudflare adds one with <code className="font-mono">p=reject</code>. That can make other mail your
                company already sends from the domain bounce.
            </WarningCard>
        </div>
    );
}

function Sender({ settings }: { settings: EmailSettings }): ReactNode {
    const { timeZone: own } = useDates();
    const queryClient = useQueryClient();
    const save = useServerFn(saveEmailSender);
    const test = useServerFn(sendTestEmail);
    const [timeZone, setTimeZone] = useState(settings.timeZone ?? own);
    const refresh = () => queryClient.invalidateQueries(emailSettingsQuery());
    const saving = useMutation({ mutationFn: (data: { from: string; timeZone: string }) => save({ data }), onSuccess: refresh });
    const testing = useMutation({ mutationFn: () => test(), onSettled: refresh });
    const error = saving.error ?? testing.error;
    function submit(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const data = validatedForm(senderSchema, event.currentTarget);
        if (!data) return;
        testing.reset();
        saving.mutate(data);
    }
    return (
        <>
            <form onSubmit={submit} onInput={(event) => (event.target as HTMLInputElement).setCustomValidity('')} className="max-w-sm space-y-3">
                <input type="hidden" name="timeZone" value={timeZone} />
                <Field
                    name="from"
                    type="email"
                    label="From address"
                    hint="An address on the domain you onboarded."
                    defaultValue={settings.from ?? ''}
                    placeholder="reports@runners.example.com"
                />
                <div className="space-y-1.5">
                    <p className="text-sm font-medium">Sending time zone</p>
                    <TimezonePicker label="Sending time zone" value={timeZone} disabled={saving.isPending} onChange={setTimeZone} />
                    <p className="text-muted-foreground text-xs">{`Reports go out at 0${sendHour}:00 in this time zone, the weekly one on Mondays.`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button type="submit" className="min-h-11" disabled={saving.isPending}>
                        Save sender
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        disabled={!settings.from || !settings.address || testing.isPending}
                        onClick={() => testing.mutate()}
                    >
                        Send test email
                    </Button>
                </div>
            </form>
            {!settings.address && <p className="text-sm">Save your own email for reports above first. The test is sent to it.</p>}
            {error && (
                <p role="alert" className="text-destructive text-sm wrap-anywhere">
                    {error.message}
                </p>
            )}
            {testing.isSuccess && (
                <p role="status" className="text-success text-sm">
                    Test sent to {settings.address}.
                </p>
            )}
        </>
    );
}

export function EmailSetup(): ReactNode {
    const { data } = useQuery(emailSettingsQuery());
    if (!data) return null;
    return (
        <SectionCard title="Email setup">
            {data.available && (
                <p className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge
                        variant="secondary"
                        className={cn('px-2.5 py-1', data.enabled ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning')}
                    >
                        {data.enabled ? 'Email is on' : 'Email is off'}
                    </Badge>
                    {!data.enabled && 'It turns on when a test email is accepted for sending.'}
                </p>
            )}
            {!data.available && <Missing />}
            <Onboarding />
            {data.available && <Sender settings={data} />}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {reportTypes.map((type) => (
                    <GitHubLink key={type} href={`${emailPaths.preview}?type=${type}`}>
                        Preview: {reportNames[type].toLowerCase()}
                    </GitHubLink>
                ))}
            </p>
        </SectionCard>
    );
}
