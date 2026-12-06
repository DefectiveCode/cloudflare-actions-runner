import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { RelativeTime } from '~/components/app/relative-time';
import { SectionCard } from '~/components/app/section-card';
import { AppPermissions } from '~/components/dashboard/app-permissions';
import { levels, statuses } from '~/components/dashboard/health-strip';
import { Notice } from '~/components/dashboard/notice';
import { failingChecks } from '~/components/dashboard/permission-fix';
import { RunnerVersionStatus, supportStates, supportText } from '~/components/dashboard/runner-version-status';
import { UpdateBanner } from '~/components/dashboard/update-banner';
import { EmailFailures } from '~/components/email/email-failures';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { Icon } from '~/components/ui/icon';
import { money, quantity } from '~/lib/format';
import { problemReasons, type Snapshot } from '~/lib/activity';
import { useDates } from '~/lib/dates';
import { emailFailuresQuery, emailSettingsQuery } from '~/lib/email-actions';
import { pages } from '~/lib/pages';
import { runnerPolicyUrl, runnerReleaseUrl } from '~/lib/runner-version';
import { versionState } from '~/lib/runner-version-state';
import { appAccessQuery } from '~/lib/snapshot';
import { capacity, deliveryLevel, outdatedItems, recentProblems, spendingState, type Level } from '~/lib/system-health';
import { cn } from '~/lib/utils';

type RowProps = { title: string; level: Level; label?: string; action?: ReactNode; children: ReactNode };

function StatusRow({ title, level, label, action, children }: RowProps): ReactNode {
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

function Repositories({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { repositories, lastJobs } = snapshot.installation;
    return (
        <Card>
            <Collapsible>
                <CardHeader>
                    <CollapsibleTrigger asChild>
                        <Button variant="ghost" className="group h-auto min-h-11 w-full justify-between px-0 text-left hover:bg-transparent">
                            <CardTitle className="section-title">
                                <h2>GitHub App access</h2>
                            </CardTitle>
                            <span className="text-muted-foreground flex items-center gap-2 text-sm font-normal">
                                {quantity(repositories.length, 'repository', 'repositories')}
                                <Icon name="chevron-down" size={12} className="transition-transform group-data-[state=open]:rotate-180" />
                            </span>
                        </Button>
                    </CollapsibleTrigger>
                </CardHeader>
                <CollapsibleContent>
                    <CardContent className="space-y-3 pt-4">
                        <p className="text-muted-foreground text-sm">The repositories the GitHub App can run jobs for.</p>
                        {repositories.length > 0 && (
                            <ul aria-label="Repositories" className="divide-y rounded-lg border">
                                {repositories.map((repository) => (
                                    <li key={repository} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
                                        <RepositoryLink repository={repository} />
                                        <span className="text-muted-foreground text-xs">
                                            {lastJobs[repository] ? (
                                                <>
                                                    Last job <RelativeTime value={lastJobs[repository]} since={snapshot.snapshotAt} />
                                                </>
                                            ) : (
                                                'No jobs recorded'
                                            )}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardContent>
                </CollapsibleContent>
            </Collapsible>
        </Card>
    );
}

export function SystemHealth({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { health, installation, snapshotAt, spending, limits } = snapshot;
    const { data: access } = useQuery(appAccessQuery());
    const { data: failures } = useQuery(emailFailuresQuery());
    const { data: email } = useQuery(emailSettingsQuery());
    const outdated = outdatedItems(snapshot);
    const permissionsBroken = access ? failingChecks(access).length > 0 : false;
    const deliveryBroken = deliveryLevel(snapshot) !== 'ok';
    const failedEmails = failures?.length ?? 0;
    const checking = access === undefined || failures === undefined;
    const clear = !checking && !outdated.length && !permissionsBroken && !deliveryBroken && !failedEmails;
    const update = installation.update;
    const status = statuses[health.status];
    const problems = recentProblems(snapshot);
    const held = spendingState(spending);
    const slots = capacity(snapshot);
    const runnerOutdated = outdated.some(({ kind }) => kind === 'runner');
    return (
        <>
            {clear ? (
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
                                {quantity(health.failedDeliveries, 'delivery', 'deliveries')} from GitHub failed and{' '}
                                {health.failedDeliveries === 1 ? 'is' : 'are'} waiting to be redelivered. They are retried automatically.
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
                        level={health.status === 'verified' ? 'ok' : health.status === 'connected' ? 'warning' : 'error'}
                        label={status.label}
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
                    <StatusRow title="Webhook delivery" level={deliveryLevel(snapshot)}>
                        <p>
                            Last event from GitHub: {health.lastEventAt ? <RelativeTime value={health.lastEventAt} since={snapshotAt} /> : 'none yet'}
                            .
                        </p>
                        <p>
                            {health.failedDeliveries > 0
                                ? `${quantity(health.failedDeliveries, 'failed delivery', 'failed deliveries')} waiting to be redelivered.`
                                : 'No failed deliveries are waiting to be redelivered.'}
                        </p>
                    </StatusRow>
                    <StatusRow
                        title="Email"
                        level={failedEmails > 0 ? 'warning' : 'ok'}
                        label={email === undefined ? 'Checking' : !email.enabled ? 'Not configured' : failedEmails > 0 ? undefined : 'Configured'}
                        action={
                            <Link to={pages.installation.to} className={inline}>
                                {email?.enabled ? 'Email settings' : 'Set up email'}
                            </Link>
                        }
                    >
                        {email === undefined ? (
                            <p>Checking the email setup…</p>
                        ) : !email.enabled ? (
                            <p>Email reports are off.</p>
                        ) : (
                            <>
                                <p>Sending from {email.domain}.</p>
                                <p>
                                    Last successful send:{' '}
                                    {email.lastSentAt ? <RelativeTime value={email.lastSentAt} since={snapshotAt} /> : 'nothing sent yet'}.
                                </p>
                                {failedEmails > 0 && <p>{quantity(failedEmails, 'email problem')}, listed above.</p>}
                            </>
                        )}
                    </StatusRow>
                    <StatusRow
                        title="Runner problems in the last 24 hours"
                        level={problems.total > 0 ? 'warning' : 'ok'}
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
                    <StatusRow title="Spending cap" level={held.level} label={spending ? undefined : 'No cap'}>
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
                    <StatusRow title="Capacity" level={slots.level}>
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
                        <StatusRow title="Runner version" level="ok" label={installation.runnerSupport ? 'Up to date' : 'Not checked'}>
                            <p>{installation.runnerVersion}</p>
                        </StatusRow>
                    )}
                    {access && !permissionsBroken && (
                        <StatusRow title="GitHub App permissions" level="ok">
                            <p>Every permission the app needs is granted.</p>
                        </StatusRow>
                    )}
                </ul>
            </SectionCard>
            <Repositories snapshot={snapshot} />
        </>
    );
}
