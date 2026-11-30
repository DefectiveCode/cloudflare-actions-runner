import type { ReactElement, ReactNode } from 'react';
import { EstimatedCost, reason } from '~/components/dashboard/estimated-cost';
import { JobBadge } from '~/components/dashboard/job-badge';
import { Field, Help, Truncated } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { Separator } from '~/components/ui/separator';
import { duration, outcome, runtime, secondsBetween, shortRefs, started, utc, wait } from '~/lib/jobs';
import type { Job } from '../../../proof';

function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <section className="min-w-0">
            <Separator className="mb-4" />
            <h3 className="mb-3 font-semibold">{title}</h3>
            {children}
        </section>
    );
}

export function JobDialog({ job, snapshotAt, trigger }: { job: Job; snapshotAt: string; trigger: ReactElement }): ReactNode {
    const run = runtime(job, snapshotAt);
    const start = started(job) ? job.startedAt : null;
    const canceled = job.conclusion === 'cancelled';
    const [waitLabel, waitHelp] = start
        ? ['Queue to start', 'Time from GitHub queuing the job to a runner starting it, including container boot and registration.']
        : canceled
          ? ['In queue before cancellation', 'Time from GitHub queuing the job until it was canceled. No runner started it.']
          : ['Time in queue', 'Time since GitHub queued the job. No runner started it.'];
    const timeline = [
        ['Queued', utc(job.createdAt), 'When GitHub queued the job.'],
        ['Started', start ? utc(start) : 'Not started', 'When a runner started the job.'],
        [
            canceled ? 'Canceled' : 'Finished',
            job.completedAt ? utc(job.completedAt) : 'Not finished',
            canceled ? 'When GitHub recorded the job as canceled.' : 'When GitHub recorded the job as complete.',
        ],
    ] as const;
    return (
        <Dialog>
            <DialogTrigger asChild>{trigger}</DialogTrigger>
            <DialogContent
                className="max-h-[90dvh] grid-cols-1 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-w-xl"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement).focus();
                }}
            >
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Job details / Attempt {job.attempt}</p>
                    <DialogTitle className="text-2xl leading-tight">{job.name}</DialogTitle>
                    <div className="flex items-center gap-1">
                        <DialogDescription>GitHub job #{job.id}</DialogDescription>
                        <Help field="GitHub job">GitHub’s numeric ID for this job. Each attempt gets its own.</Help>
                    </div>
                </header>
                <div className="flex items-center gap-1">
                    <JobBadge job={job} />
                    <Help field="Outcome">The job’s current status, or its result once GitHub marked it complete.</Help>
                </div>
                <Section title="Overview">
                    <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                        <Field label="Repository" help="The GitHub repository whose workflow queued this job.">
                            <Truncated value={job.repository} />
                        </Field>
                        <Field label="Branch" help="The branch the workflow ran against.">
                            <Truncated value={job.branch} />
                        </Field>
                        <Field label="Commit" help="The commit the run checked out, shown as its first seven characters.">
                            <a
                                href={`https://github.com/${job.repository}/commit/${job.headSha}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={job.headSha}
                                className="inline-flex items-center gap-1.5 font-mono underline underline-offset-4"
                            >
                                {job.headSha.slice(0, 7)}
                                <Icon name="arrow-up-right-from-square" size={11} />
                            </a>
                        </Field>
                        <Field label="Trigger" help="The GitHub event that started the run, and the account behind it.">
                            <Truncated value={`${job.event} by ${job.actor}`} />
                        </Field>
                        <Field label="Run title" help="The title GitHub shows for this workflow run." className="sm:col-span-2">
                            <Truncated value={job.displayTitle} />
                        </Field>
                        <Field label="Workflow" help="The name of the workflow that defines this job.">
                            <Truncated value={job.workflowName} />
                        </Field>
                        <Field label="Workflow file" help="The file in the repository that defines the workflow.">
                            <Truncated value={job.workflowPath} className="font-mono text-xs leading-5" />
                        </Field>
                        <Field label="Workflow run / attempt" help="The run that contains this job, and which attempt of that run this is.">
                            <Truncated value={`#${job.runId} · attempt ${job.attempt}`} />
                        </Field>
                    </dl>
                </Section>
                <Section title="Runner">
                    <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                        <Field
                            label="Runner profile"
                            help="The size requested in runs-on: 2 vCPU, 8 GiB memory and 16 GB disk on Cloudflare Containers standard-3."
                        >
                            <Truncated value={job.profile} />
                        </Field>
                        <Field label="Requested label" help="The runs-on label the job asked for, which names the run and runner size.">
                            <Truncated value={job.label} className="font-mono text-xs leading-5" />
                        </Field>
                        <Field
                            label="Assigned runner"
                            help="The name we gave the one-time runner registration. GitHub picked this runner for the job."
                        >
                            <Truncated value={job.runnerName ?? 'Unassigned'} />
                        </Field>
                        <Field
                            label="Runner ID"
                            help="GitHub’s numeric ID for the one-time runner registration created for this job. The runner is removed after the job, so the ID is not reused as a machine identity."
                        >
                            {job.runnerId ?? 'Unassigned'}
                        </Field>
                        <Field label="Runner group" help="The GitHub runner group the assigned runner belonged to.">
                            <Truncated value={job.runnerGroup ?? 'Unassigned'} />
                        </Field>
                    </dl>
                </Section>
                <Section title="Timing">
                    <dl className="bg-muted grid grid-cols-2 gap-3 rounded-lg p-3 sm:grid-cols-3">
                        <Field label={waitLabel} help={waitHelp} className="flex flex-col justify-between">
                            {duration(wait(job, snapshotAt))}
                        </Field>
                        <Field label="Execution time" help="Time the job’s steps ran." className="flex flex-col justify-between">
                            {run === null ? 'Not started' : duration(run)}
                        </Field>
                        <Field label="Estimated cost" help={reason} className="flex flex-col justify-between">
                            <EstimatedCost className="-my-2 -ms-3 size-9" />
                        </Field>
                    </dl>
                    <dl className="mt-3 space-y-2">
                        {timeline.map(([label, value, help]) => (
                            <div key={label} className="flex flex-wrap items-center justify-between gap-x-3">
                                <dt className="text-muted-foreground flex items-center gap-1 text-sm">
                                    {label}
                                    <Help field={label}>{help}</Help>
                                </dt>
                                <dd className="font-mono text-xs leading-6 whitespace-nowrap">{value}</dd>
                            </div>
                        ))}
                    </dl>
                </Section>
                <Section title="Steps">
                    {job.steps.length ? (
                        <ol className="divide-y">
                            {job.steps.map((step, index) => (
                                <li key={`${index}-${step.name}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                                    <Truncated value={step.name} display={shortRefs(step.name)} className="flex-1" />
                                    <span className="text-muted-foreground shrink-0 text-xs">
                                        {outcome(step)}
                                        {step.startedAt && step.completedAt && ` · ${duration(secondsBetween(step.startedAt, step.completedAt))}`}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="text-muted-foreground text-sm">{start ? 'No steps recorded.' : 'No workflow steps ran.'}</p>
                    )}
                </Section>
                <Button asChild className="min-h-11 justify-self-start">
                    <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer">
                        View job on GitHub <Icon name="arrow-up-right-from-square" size={14} />
                    </a>
                </Button>
            </DialogContent>
        </Dialog>
    );
}
