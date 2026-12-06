import type { ReactNode } from 'react';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import type { GraphJob } from '~/lib/graph';
import { secondsBetween } from '~/lib/jobs';
import { duration } from '~/lib/format';

type GraphJobsProps = { jobs: readonly GraphJob[]; selected: number | undefined; onSelect: (jobId: number) => void };

export function GraphJobs({ jobs, selected, onSelect }: GraphJobsProps): ReactNode {
    return (
        <ul className="space-y-0.5">
            {jobs.map((job) => (
                <li key={job.id} className="flex items-center gap-2 py-1">
                    <Button
                        variant="ghost"
                        aria-pressed={job.id === selected}
                        className="aria-pressed:bg-card aria-pressed:border-primary h-auto min-h-11 min-w-0 flex-1 justify-start gap-x-3 border border-transparent px-2 text-left whitespace-normal aria-pressed:shadow-xs max-sm:flex-wrap max-sm:gap-y-0.5 max-sm:py-1.5"
                        onClick={() => onSelect(job.id)}
                    >
                        <GraphStatus status={job.status} conclusion={job.conclusion} />
                        <span className="min-w-0 flex-1 wrap-anywhere">{job.name}</span>
                        <span className="text-muted-foreground text-xs font-normal tabular-nums max-sm:basis-full max-sm:ps-6.5">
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
