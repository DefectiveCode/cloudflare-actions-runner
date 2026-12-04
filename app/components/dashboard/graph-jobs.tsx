import type { ReactNode } from 'react';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import type { GraphJob } from '~/lib/graph';
import { duration, secondsBetween } from '~/lib/jobs';

type GraphJobsProps = { jobs: readonly GraphJob[]; selected: number | undefined; onSelect: (jobId: number) => void };

export function GraphJobs({ jobs, selected, onSelect }: GraphJobsProps): ReactNode {
    return (
        <ul className="divide-y">
            {jobs.map((job) => (
                <li key={job.id} className="flex items-center gap-2 py-1">
                    <Button
                        variant="ghost"
                        aria-pressed={job.id === selected}
                        className="aria-pressed:bg-accent h-auto min-h-11 min-w-0 flex-1 flex-wrap justify-start gap-x-3 px-2 text-left whitespace-normal"
                        onClick={() => onSelect(job.id)}
                    >
                        <GraphStatus status={job.status} conclusion={job.conclusion} />
                        <span className="min-w-0 flex-1 wrap-anywhere">{job.name}</span>
                        <span className="text-muted-foreground text-xs font-normal tabular-nums">
                            {stateLabel(job)}
                            {job.startedAt && job.completedAt && ` · ${duration(secondsBetween(job.startedAt, job.completedAt))}`}
                        </span>
                    </Button>
                    <Button asChild variant="ghost" size="icon-sm">
                        <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${job.name} on GitHub`}>
                            <Icon name="arrow-up-right-from-square" size={12} />
                        </a>
                    </Button>
                </li>
            ))}
        </ul>
    );
}
