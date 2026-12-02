import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { SectionCard } from '~/components/app/section-card';
import { statuses, type RunnerUpdate } from '~/components/dashboard/health-strip';
import { Badge } from '~/components/ui/badge';
import { ago, quantity, utc } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';
import type { Health, Installation } from '~/lib/activity';

type HealthDetailsProps = { health: Health; installation: Installation; snapshotAt: string; update?: RunnerUpdate };

export function HealthDetails({ health, installation, snapshotAt, update }: HealthDetailsProps): ReactNode {
    const status = statuses[health.status];
    const now = useNow(snapshotAt);
    const { repositories, lastJobs, runnerVersion } = installation;
    return (
        <>
            <SectionCard title="Installation status">
                <Badge variant="secondary" className={cn('rounded-full px-2.5 py-1', status.tone)}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {status.label}
                </Badge>
                <p className="text-sm">{status.help}</p>
                {health.status !== 'verified' && (
                    <Link to="/setup" className="text-sm underline underline-offset-4">
                        Open the setup guide
                    </Link>
                )}
            </SectionCard>
            <SectionCard title="Last GitHub event">
                <p className="font-medium">{health.lastEventAt ? `${ago(health.lastEventAt, now)} · ${utc(health.lastEventAt)}` : 'No jobs yet'}</p>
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
                                    {lastJobs[repository] ? `Last job ${utc(lastJobs[repository])}` : 'No jobs recorded'}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </SectionCard>
            <SectionCard title="Runner version">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                    {runnerVersion}
                    {update && (
                        <Badge variant="secondary" className="bg-warning-surface text-warning rounded-full px-2.5 py-1">
                            Update available: {update.version}
                        </Badge>
                    )}
                </p>
                <p className="text-muted-foreground text-sm">The GitHub Actions runner version built into new containers.</p>
                {update && (
                    <p className="text-sm">
                        Deploy a version of this Worker that uses the newer runner image. <GitHubLink href={update.href}>Release notes</GitHubLink>
                    </p>
                )}
            </SectionCard>
        </>
    );
}
