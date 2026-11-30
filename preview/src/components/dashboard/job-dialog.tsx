import type { ReactElement, ReactNode } from 'react';
import { JobBadge } from '~/components/dashboard/job-badge';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { Separator } from '~/components/ui/separator';
import { duration, outcome, runtime, secondsBetween, started, utc, wait } from '~/lib/jobs';
import type { Job } from '../../../proof';

export function JobDialog({ job, snapshotAt, trigger }: { job: Job; snapshotAt: string; trigger: ReactElement }): ReactNode {
    const run = runtime(job, snapshotAt);
    const start = started(job) ? job.startedAt : null;
    const facts = [
        ['Repository', job.repository],
        ['Branch', job.branch],
        ['Workflow run', `#${job.runId}`],
        ['Runner profile', job.profile],
        ['Assigned runner', job.runnerName ?? 'Unassigned'],
        ...(job.runnerId === null ? [] : [['Runner ID', job.runnerId]]),
    ];
    const timeline = [
        ['Queued', utc(job.createdAt)],
        ['Started', start ? utc(start) : 'Not started'],
        [job.conclusion === 'cancelled' ? 'Canceled' : 'Finished', job.completedAt ? utc(job.completedAt) : 'Not finished'],
    ];
    const totals = [
        [
            start ? 'Queue to start' : job.conclusion === 'cancelled' ? 'In queue before cancellation' : 'Time in queue',
            duration(wait(job, snapshotAt)),
        ],
        ['Execution time', run === null ? 'Not started' : duration(run)],
        [
            'Estimated cost',
            <>
                —<span className="text-muted-foreground mt-1 block text-xs font-normal">Container stop time not recorded</span>
            </>,
        ],
    ] as const;
    return (
        <Dialog>
            <DialogTrigger asChild>{trigger}</DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-xl">
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Job details / Attempt {job.attempt}</p>
                    <DialogTitle className="text-2xl leading-tight">{job.name}</DialogTitle>
                    <DialogDescription>GitHub job #{job.id}</DialogDescription>
                </header>
                <div>
                    <JobBadge job={job} />
                </div>
                <dl className="grid grid-cols-2 gap-x-5 gap-y-4">
                    {facts.map(([label, value]) => (
                        <div key={label} className="min-w-0">
                            <dt className="text-muted-foreground text-xs">{label}</dt>
                            <dd className="mt-1 text-sm font-medium wrap-anywhere">{value}</dd>
                        </div>
                    ))}
                </dl>
                <Separator />
                <section>
                    <h3 className="font-semibold">Timeline</h3>
                    <dl className="mt-3 space-y-2 text-sm">
                        {timeline.map(([label, value]) => (
                            <div key={label} className="flex flex-wrap justify-between gap-x-3">
                                <dt className="text-muted-foreground">{label}</dt>
                                <dd className="font-mono text-xs leading-5">{value}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
                <dl className="bg-muted grid grid-cols-3 gap-4 rounded-lg p-4">
                    {totals.map(([label, value]) => (
                        <div key={label} className="min-w-0">
                            <dt className="text-muted-foreground text-xs">{label}</dt>
                            <dd className="mt-1 text-sm font-medium">{value}</dd>
                        </div>
                    ))}
                </dl>
                <section>
                    <h3 className="font-semibold">Workflow steps</h3>
                    {job.steps.length ? (
                        <ol className="mt-2 divide-y">
                            {job.steps.map((step, index) => (
                                <li key={`${index}-${step.name}`} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                                    <span className="min-w-0 wrap-anywhere">{step.name}</span>
                                    <span className="text-muted-foreground shrink-0 text-xs">
                                        {outcome(step)}
                                        {step.startedAt && step.completedAt && ` · ${duration(secondsBetween(step.startedAt, step.completedAt))}`}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="text-muted-foreground mt-2 text-sm">{start ? 'No steps recorded.' : 'No workflow steps ran.'}</p>
                    )}
                </section>
                <Button asChild className="min-h-11 justify-self-start">
                    <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer">
                        View job on GitHub <Icon name="arrow-up-right-from-square" size={14} />
                    </a>
                </Button>
            </DialogContent>
        </Dialog>
    );
}
