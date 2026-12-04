import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CodeBlock } from '~/components/app/code-block';
import { Field } from '~/components/app/field';
import { GitHubLink } from '~/components/app/github-link';
import { SectionCard } from '~/components/app/section-card';
import { TimezonePicker } from '~/components/app/timezone-picker';
import { External } from '~/components/dashboard/external';
import { Help } from '~/components/dashboard/job-field';
import { WarningCard } from '~/components/dashboard/notice';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { emailSendingDashboardUrl } from '~/lib/cloudflare';
import { useDates } from '~/lib/dates';
import { emailPaths, reportNames, reportTypes, sendHour, type EmailSettings } from '~/lib/email';
import { emailSettingsQuery, saveEmailSender, sendTestEmail, senderSchema } from '~/lib/email-actions';
import { validatedForm } from '~/lib/form';
import { cn } from '~/lib/utils';

const records = (domain: string) => `# Bounce handling
MX   cf-bounce.${domain}
     route1, route2 and route3.mx.cloudflare.net
# SPF
TXT  cf-bounce.${domain}
     v=spf1 include:_spf.mx.cloudflare.net ~all
# DKIM
TXT  cf-bounce._domainkey.${domain}
     v=DKIM1; … a key Cloudflare generates
# DMARC, added only if there is none
TXT  _dmarc.${domain}
     v=DMARC1; p=reject;`;

function Step({ number, title, help, children }: { number?: number; title: string; help?: ReactNode; children: ReactNode }): ReactNode {
    return (
        <li className="flex gap-3">
            {number && (
                <span
                    aria-hidden="true"
                    className="bg-muted text-muted-foreground grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold"
                >
                    {number}
                </span>
            )}
            <div className="min-w-0 flex-1 space-y-3">
                <h3 className="flex min-h-7 items-center gap-1 text-sm font-semibold">
                    {title}
                    {help && <Help field={title}>{help}</Help>}
                </h3>
                {children}
            </div>
        </li>
    );
}

function DomainSteps(): ReactNode {
    return (
        <>
            <Step
                number={1}
                title="Pick a sending subdomain"
                help="Each sending domain builds its own reputation with inbox providers, so a subdomain keeps these emails apart from your other mail."
            >
                <p className="text-sm">
                    Use one just for these reports, such as <code className="font-mono">runners.example.com</code>. Its domain must use Cloudflare
                    DNS, in the same Cloudflare account as this Worker.
                </p>
            </Step>
            <Step number={2} title="Onboard it in Cloudflare">
                <ol className="list-decimal space-y-1 ps-5 text-sm">
                    <li>
                        Open <strong>Compute</strong> → <strong>Email Service</strong> → <strong>Email Sending</strong>.
                    </li>
                    <li>
                        Select <strong>Onboard Domain</strong> and choose your subdomain.
                    </li>
                    <li>
                        Review the DNS records, then select <strong>Done</strong>.
                    </li>
                </ol>
                <External href={emailSendingDashboardUrl}>Open Email Sending</External>
                <p className="text-muted-foreground text-xs">Sending to anyone but your own verified addresses needs the Workers Paid plan.</p>
            </Step>
            <Step
                number={3}
                title="Let Cloudflare add the DNS records"
                help="MX receives bounces. SPF says Cloudflare may send for you. DKIM signs each message. DMARC tells inboxes what to do with mail that fails those checks."
            >
                <p className="text-sm">Cloudflare creates these for you. There is nothing to type.</p>
                <CodeBlock code={records('runners.example.com')} lang="bash" title="Records for runners.example.com" />
                <WarningCard role="status">
                    On a domain with no DMARC record, Cloudflare adds one with <code className="font-mono">p=reject</code>. If other services already
                    send mail from that domain, it can be rejected. A new subdomain avoids that.
                </WarningCard>
            </Step>
            <Step number={4} title="Wait for the records">
                <p className="text-sm">
                    Usually 5 to 15 minutes, and up to 24 hours. Their status is on the domain's <strong>Settings</strong> page under Email Sending.
                </p>
            </Step>
        </>
    );
}

export function EmailSetupFlow({ settings, recipient }: { settings: EmailSettings; recipient?: ReactNode }): ReactNode {
    return (
        <ol aria-label="Set up email sending" className="space-y-6">
            {settings.enabled ? (
                <li>
                    <details>
                        <summary className="cursor-pointer text-sm font-medium">How to set up a sending domain</summary>
                        <ol className="mt-4 space-y-6">
                            <DomainSteps />
                        </ol>
                    </details>
                </li>
            ) : (
                <DomainSteps />
            )}
            <Step number={settings.enabled ? undefined : 5} title={settings.enabled ? 'Sender' : 'Send a test email'}>
                <p className="text-sm">
                    {settings.enabled
                        ? 'Changing the from address turns email off until another test is accepted.'
                        : 'Email turns on once Cloudflare accepts a test for sending.'}
                </p>
                {recipient}
                <Sender settings={settings} />
            </Step>
        </ol>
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
            {!settings.address && <p className="text-sm">Save your email for reports first. The test is sent to it.</p>}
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
            <p className="flex flex-wrap items-center gap-2 text-sm">
                <Badge
                    variant="secondary"
                    className={cn('px-2.5 py-1', data.enabled ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning')}
                >
                    {data.enabled ? 'Email is on' : 'Email is off'}
                </Badge>
            </p>
            <div className="max-w-2xl">
                <EmailSetupFlow settings={data} />
            </div>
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
