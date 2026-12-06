import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { RelativeTime } from '~/components/app/relative-time';
import { SectionCard } from '~/components/app/section-card';
import { AppPermissions } from '~/components/dashboard/app-permissions';
import { levels, statuses } from '~/components/dashboard/health-strip';
import { Notice } from '~/components/dashboard/notice';
import { RunnerVersionStatus, supportStates, supportText } from '~/components/dashboard/runner-version-status';
import { UpdateBanner } from '~/components/dashboard/update-banner';
import { EmailFailures } from '~/components/email/email-failures';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { money, quantity } from '~/lib/format';
import { problemReasons, type Snapshot } from '~/lib/activity';
import { useDates } from '~/lib/dates';
import { emailFailuresQuery, emailSettingsQuery } from '~/lib/email-actions';
import { pages } from '~/lib/pages';
import { runnerPolicyUrl, runnerReleaseUrl } from '~/lib/runner-version';
import { versionState } from '~/lib/runner-version-state';
import { appAccessQuery } from '~/lib/snapshot';
import { assess, capacity, lastSend, recentProblems, spendingState, type Level, type Row } from '~/lib/system-health';
import { systemHealthQuery } from '~/lib/system-health-actions';
import { cn } from '~/lib/utils';

type RowProps = { title: string; row: Row; action?: ReactNode; children: ReactNode };

function StatusRow({ title, row: { level, label }, action, children }: RowProps): ReactNode {
    return (
        <li data-level={level} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-4 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 basis-64 space-y-1">
                <h3 className="text-sm font-semibold">{title}</h3>
                <div className="text-muted-foreground space-y-1 text-sm wrap-anywhere">{children}</div>
            </div>
            <div className="flex items-center gap-3">
                {action}
                <Badge variant="secondary" className={cn('px-2.5 py-1', levels[level].tone)}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {label ?? levels[level].label}
                </Badge>
            </div>
        </li>
    );
}

const inline = 'text-sm underline underline-offset-4';

function RunnerVersionCard({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const dates = useDates();
    const { runnerVersion, runnerSupport: support, runnerDownload: reported } = snapshot.installation;
    if (!support) return null;
    const state = versionState(support, reported);
    return (
        <SectionCard title="Runner version is out of date">
            <p className="flex flex-wrap items-center gap-2 font-medium">
                {runnerVersion}
                <span className={cn('inline-flex items-center gap-1 text-sm', supportStates[state].tone)}>
                    <RunnerVersionStatus support={support} reported={reported} />
                    {supportStates[state].label}
                </span>
            </p>
            <p className="text-sm">{supportText(support, reported, dates)}</p>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <GitHubLink href={runnerReleaseUrl(support.latest)}>Release notes for {support.latest}</GitHubLink>
                <GitHubLink href={runnerPolicyUrl}>GitHub’s update rule</GitHubLink>
            </p>
        </SectionCard>
    );
}

export const visibleRepositories = 5;

function RepositoryRow({ repository, snapshot }: { repository: string; snapshot: Snapshot }): ReactNode {
    const last = snapshot.installation.lastJobs[repository];
    return (
        <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
            <RepositoryLink repository={repository} />
            <span className="text-muted-foreground text-xs">
                {last ? (
                    <>
                        Last job <RelativeTime value={last} since={snapshot.snapshotAt} />
                    </>
                ) : (
                    'No jobs recorded'
                )}
            </span>
        </li>
    );
}

function Repositories({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { repositories } = snapshot.installation;
    const [open, setOpen] = useState(false);
    const shown = repositories.slice(0, visibleRepositories);
    const rest = repositories.slice(visibleRepositories);
    if (open && rest.length === 0) setOpen(false);
    return (
        <Card>
            <CardHeader className="flex-row items-baseline justify-between gap-3">
                <CardTitle className="section-title">
                    <h2>GitHub App access</h2>
                </CardTitle>
                <span className="text-muted-foreground text-sm">{quantity(repositories.length, 'repository', 'repositories')}</span>
            </CardHeader>
            <CardContent className="space-y-3">
                <p className="text-muted-foreground text-sm">The repositories the GitHub App can run jobs for.</p>
                {repositories.length > 0 && (
                    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
                        <div className="divide-y rounded-lg border">
                            <ul aria-label="Repositories" className="divide-y">
                                {shown.map((repository) => (
                                    <RepositoryRow key={repository} repository={repository} snapshot={snapshot} />
                                ))}
                            </ul>
                            {rest.length > 0 && (
                                <CollapsibleContent forceMount className="data-[state=closed]:hidden">
                                    <ul aria-label="More repositories" className="divide-y">
                                        {rest.map((repository) => (
                                            <RepositoryRow key={repository} repository={repository} snapshot={snapshot} />
                                        ))}
                                    </ul>
                                </CollapsibleContent>
                            )}
                        </div>
                        {rest.length > 0 && (
                            <CollapsibleTrigger asChild>
                                <Button variant="link" className="h-auto min-h-11 px-0">
                                    {open ? 'Show fewer' : `Show ${rest.length} more`}
                                </Button>
                            </CollapsibleTrigger>
                        )}
                    </Collapsible>
                )}
            </CardContent>
        </Card>
    );
}

export function SystemHealth({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { health, installation, snapshotAt, spending, limits } = snapshot;
    const access = useQuery(appAccessQuery());
    const failures = useQuery(emailFailuresQuery());
    const email = useQuery(emailSettingsQuery());
    const system = useQuery(systemHealthQuery());
    const assessment = assess(snapshot, { access, failures, email, system });
    const { outdated, rows, permissionsBroken, deliveryBroken, failedDeliveries, failedEmails } = assessment;
    const status = statuses[health.status];
    const send = lastSend(system);
    const problems = recentProblems(snapshot);
    const held = spendingState(spending);
    const slots = capacity(snapshot);
    const runnerOutdated = outdated.includes('runner');
    const update = installation.update;
    return (
        <>
            {assessment.clear ? (
                <Notice role="status" icon="circle-check" className="bg-success-surface text-success">
                    <p>Everything is up to date and working.</p>
                </Notice>
            ) : (
                <>
                    {update && <UpdateBanner {...update} />}
                    {runnerOutdated && <RunnerVersionCard snapshot={snapshot} />}
                    {permissionsBroken && <AppPermissions />}
                    {deliveryBroken && (
                        <SectionCard title="Webhook deliveries failed">
                            <p className="text-sm">
                                {quantity(failedDeliveries, 'delivery', 'deliveries')} from GitHub failed and {failedDeliveries === 1 ? 'is' : 'are'}{' '}
                                waiting to be redelivered. They are retried automatically.
                            </p>
                        </SectionCard>
                    )}
                    {failedEmails > 0 && <EmailFailures />}
                </>
            )}
            <SectionCard title="Status">
                <ul aria-label="Status" className="divide-y">
                    <StatusRow
                        title="Installation"
                        row={{ ...rows.installation, label: status.label }}
                        action={
                            health.status !== 'verified' && (
                                <Link to="/setup" className={inline}>
                                    Open the setup guide
                                </Link>
                            )
                        }
                    >
                        <p>{status.help}</p>
                    </StatusRow>
                    <StatusRow title="Webhook delivery" row={rows.webhook}>
                        <p>
                            Last event from GitHub: {health.lastEventAt ? <RelativeTime value={health.lastEventAt} since={snapshotAt} /> : 'none yet'}
                            .
                        </p>
                        <p>
                            {!system.data
                                ? 'Failed deliveries could not be read yet.'
                                : failedDeliveries > 0
                                  ? `${quantity(failedDeliveries, 'failed delivery', 'failed deliveries')} waiting to be redelivered.`
                                  : 'No failed deliveries are waiting to be redelivered.'}
                        </p>
                    </StatusRow>
                    <StatusRow
                        title="Email"
                        row={rows.email}
                        action={
                            <Link to={pages.installation.to} className={inline}>
                                {email.data?.enabled ? 'Email settings' : 'Set up email'}
                            </Link>
                        }
                    >
                        {!email.data || !failures.data ? (
                            <p>{email.isError || failures.isError ? 'The email setup could not be read.' : 'Checking the email setup…'}</p>
                        ) : !email.data.enabled ? (
                            <p>Email reports are off.</p>
                        ) : (
                            <>
                                <p>Sending from {email.data.domain}.</p>
                                <p>
                                    Last successful send:{' '}
                                    {send === 'checking' ? (
                                        'Checking…'
                                    ) : send === 'unavailable' ? (
                                        'Unavailable'
                                    ) : send.at ? (
                                        <RelativeTime value={send.at} since={snapshotAt} />
                                    ) : (
                                        'nothing sent yet'
                                    )}
                                    .
                                </p>
                                {failedEmails > 0 && <p>{quantity(failedEmails, 'email problem')}, listed above.</p>}
                            </>
                        )}
                    </StatusRow>
                    <StatusRow
                        title="Runner problems in the last 24 hours"
                        row={rows.problems}
                        action={
                            <Link to="/" className={inline}>
                                See the dashboard
                            </Link>
                        }
                    >
                        <p>
                            {problems.total === 0
                                ? 'No runner problems.'
                                : problems.reasons.map(([reason, count]) => `${count} ${problemReasons[reason].label.toLowerCase()}`).join(', ') +
                                  '.'}
                        </p>
                    </StatusRow>
                    <StatusRow title="Spending cap" row={rows.spending}>
                        {spending ? (
                            <>
                                <p>
                                    {money(spending.spent)} of {money(spending.cap)} estimated this month.
                                </p>
                                <p>
                                    {held.held ? (
                                        <>
                                            New runners are held until <RelativeTime value={spending.resetsAt} since={snapshotAt} />.
                                        </>
                                    ) : (
                                        'New runners are not held.'
                                    )}
                                </p>
                            </>
                        ) : (
                            <p>No monthly spending cap is set.</p>
                        )}
                    </StatusRow>
                    <StatusRow title="Capacity" row={rows.capacity}>
                        <p>
                            {quantity(slots.running, 'runner')} running of {limits.concurrent} allowed at once.
                        </p>
                        <p>
                            {slots.oldest ? (
                                <>
                                    {quantity(slots.waiting, 'job')} waiting for a slot, the oldest queued{' '}
                                    <RelativeTime value={slots.oldest} since={snapshotAt} />.
                                </>
                            ) : (
                                'No job is waiting for a slot.'
                            )}
                        </p>
                    </StatusRow>
                    {!runnerOutdated && (
                        <StatusRow title="Runner version" row={rows.runner}>
                            <p>{installation.runnerVersion}</p>
                        </StatusRow>
                    )}
                    {access.data && !permissionsBroken && (
                        <StatusRow title="GitHub App permissions" row={rows.permissions}>
                            <p>Every permission the app needs is granted.</p>
                        </StatusRow>
                    )}
                </ul>
            </SectionCard>
            <Repositories snapshot={snapshot} />
        </>
    );
}
