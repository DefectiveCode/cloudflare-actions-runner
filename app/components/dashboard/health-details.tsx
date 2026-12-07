import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { RelativeTime } from '~/components/app/relative-time';
import { SectionCard } from '~/components/app/section-card';
import { statuses } from '~/components/dashboard/health-strip';
import { RunnerVersionStatus, supportStates, supportText, versionState } from '~/components/dashboard/runner-version-status';
import { Badge } from '~/components/ui/badge';
import { useDates } from '~/lib/dates';
import { useIsAdmin } from '~/lib/member';
import { runnerPolicyUrl, runnerReleaseUrl } from '~/lib/runner-version';
import { cn } from '~/lib/utils';
import type { Health, Installation } from '~/lib/activity';
import { quantity } from '~/lib/format';

type HealthDetailsProps = { health: Health; installation: Installation; snapshotAt: string };

export function HealthDetails({ health, installation, snapshotAt }: HealthDetailsProps): ReactNode {
    const status = statuses[health.status];
    const admin = useIsAdmin();
    const dates = useDates();
    const { repositories, lastJobs, runnerVersion, runnerSupport: support, runnerDownload: reported } = installation;
    return (
        <>
            <SectionCard title="Installation status">
                <Badge variant="secondary" className={cn('px-2.5 py-1', status.tone)}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {status.label}
                </Badge>
                <p className="text-sm">{status.help}</p>
                {admin && health.status !== 'verified' && (
                    <Link to="/setup" className="text-sm underline underline-offset-4">
                        Open the setup guide
                    </Link>
                )}
            </SectionCard>
            <SectionCard title="Last GitHub event">
                <p className="font-medium">{health.lastEventAt ? <RelativeTime value={health.lastEventAt} since={snapshotAt} /> : 'No jobs yet'}</p>
                <p className="text-muted-foreground text-sm">When GitHub last delivered a webhook to this installation.</p>
            </SectionCard>
            <SectionCard title="GitHub App access">
                <p className="text-muted-foreground text-sm">
                    {quantity(repositories.length, 'repository', 'repositories')} the GitHub App can run jobs for.
                </p>
                {repositories.length > 0 && (
                    <ul aria-label="Repositories" className="divide-y rounded-lg border">
                        {repositories.map((repository) => (
                            <li key={repository} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
                                <RepositoryLink repository={repository} />
                                <span className="text-muted-foreground text-xs">
                                    {lastJobs[repository] ? (
                                        <>
                                            Last job <RelativeTime value={lastJobs[repository]} since={snapshotAt} />
                                        </>
                                    ) : (
                                        'No jobs recorded'
                                    )}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </SectionCard>
            <SectionCard title="Runner version">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                    {runnerVersion}
                    {support && (
                        <span className={cn('inline-flex items-center gap-1 text-sm', supportStates[versionState(support, reported)].tone)}>
                            <RunnerVersionStatus support={support} reported={reported} />
                            {supportStates[versionState(support, reported)].label}
                        </span>
                    )}
                </p>
                <p className="text-muted-foreground text-sm">The GitHub Actions runner version new containers use.</p>
                <p className="text-sm">{support ? supportText(support, reported, dates) : 'The latest runner release has not been checked yet.'}</p>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {support && support.state !== 'current' && (
                        <GitHubLink href={runnerReleaseUrl(support.latest)}>Release notes for {support.latest}</GitHubLink>
                    )}
                    <GitHubLink href={runnerPolicyUrl}>GitHub’s update rule</GitHubLink>
                </p>
            </SectionCard>
        </>
    );
}
