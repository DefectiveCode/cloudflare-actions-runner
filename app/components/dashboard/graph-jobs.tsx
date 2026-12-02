import type { ReactNode } from 'react';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import type { GraphJob } from '~/lib/graph';
import { duration, secondsBetween } from '~/lib/jobs';

export type JobList = { jobs: readonly GraphJob[]; details: (job: GraphJob) => (() => void) | undefined };

export function GraphJobs({ jobs, details }: JobList): ReactNode {
    return (
        <ul className="divide-y">
            {jobs.map((job) => {
                const open = details(job);
                return (
                    <li key={job.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                        <GraphStatus status={job.status} conclusion={job.conclusion} />
                        <span className="min-w-0 flex-1 wrap-anywhere">{job.name}</span>
                        <span className="text-muted-foreground text-xs tabular-nums">
                            {stateLabel(job)}
                            {job.startedAt && job.completedAt && ` · ${duration(secondsBetween(job.startedAt, job.completedAt))}`}
                        </span>
                        {open && (
                            <Button variant="outline" size="sm" onClick={open} aria-label={`Details for ${job.name}`}>
                                Details
                            </Button>
                        )}
                        <Button asChild variant="ghost" size="icon-sm">
                            <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${job.name} on GitHub`}>
                                <Icon name="arrow-up-right-from-square" size={12} />
                            </a>
                        </Button>
                    </li>
                );
            })}
        </ul>
    );
}
