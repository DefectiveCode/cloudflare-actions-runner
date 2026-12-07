import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { RelativeTime } from '~/components/app/relative-time';
import { DetailDialog, Section } from '~/components/dashboard/detail-dialog';
import { Field, Help, Truncated } from '~/components/dashboard/job-field';
import { RunnerOutputView } from '~/components/dashboard/runner-output';
import { LogSkeleton } from '~/components/dashboard/skeletons';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { cost, costHelp, isProblem, problemReasons, totalCost, type ProblemLaunch, type ProblemReason, type Records } from '~/lib/activity';
import { instanceSpec, profileText } from '~/lib/cloudflare';
import { useDates } from '~/lib/dates';
import { secondsBetween } from '~/lib/jobs';
import type { Job } from '~/lib/proof';
import { futureRunnerTroubleshootingDocsUrl } from '~/lib/pages';
import { isUpdating } from '~/lib/updating';
import { runnerOutputQuery } from '~/lib/snapshot';
import { duration, formatCount, money, quantity } from '~/lib/format';

const problemCostHelp = `Estimated compute of the launches in this period that ended as a runner problem: the container failed to start, no job claimed it in time, it hit the maximum lifetime before its job finished, it was lost mid-job, or it was stopped because its job did not match. Runners that finished their job are not counted, even when the job failed. ${costHelp}`;

function RunnerOutputSection({ name }: { name: string }): ReactNode {
    const { data, error, failureReason } = useQuery(runnerOutputQuery(name));
    if (data) return <RunnerOutputView {...data} />;
    if (!error && isUpdating(failureReason)) {
        return (
            <p role="status" className="text-muted-foreground text-sm">
                Updating…
            </p>
        );
    }
    if (!error) return <LogSkeleton />;
    return (
        <p role="status" className="text-muted-foreground text-sm">
            {error.message}
        </p>
    );
}

function ProblemDetails({ launch, job, snapshotAt }: { launch: ProblemLaunch; job: Job | undefined; snapshotAt: string }): ReactNode {
    const { dateTime } = useDates();
    return (
        <>
            <Section title="Runner">
                <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                    <Field label="Runner name" help="The name given to this one-time runner.">
                        <Truncated value={launch.runnerName} />
                    </Field>
                    <Field label="Machine type" help={`${instanceSpec(launch.profile)}.`}>
                        <Truncated value={profileText(launch.profile)} />
                    </Field>
                    <Field label="Repository" help="The repository whose job caused this runner to launch.">
                        <RepositoryLink repository={launch.repository} truncate />
                    </Field>
                    {job && (
                        <Field label="Job" help="The job this runner was given.">
                            <Truncated value={job.name} />
                        </Field>
                    )}
                </dl>
            </Section>
            <Section title="Timing and cost">
                <dl className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                    <Field label="Launched" help="When the container launch was requested.">
                        {dateTime(launch.launchedAt)}
                    </Field>
                    <Field label="Claimed" help="When GitHub gave the runner a job.">
                        {launch.claimedAt ? dateTime(launch.claimedAt) : 'Never claimed'}
                    </Field>
                    <Field label="Stopped" help="When the container stopped.">
                        {dateTime(launch.stoppedAt)}
                    </Field>
                    <Field label="Container time" help="Time from launch to stop.">
                        {duration(secondsBetween(launch.launchedAt, launch.stoppedAt))}
                    </Field>
                    <Field label="Estimated cost" help={costHelp}>
                        {money(cost(launch, snapshotAt))}
                    </Field>
                </dl>
            </Section>
            <Section title="Runner output">
                <RunnerOutputSection name={launch.runnerName} />
            </Section>
        </>
    );
}

function ReasonDialog({
    reason,
    launches,
    jobs,
    snapshotAt,
    children,
}: {
    reason: ProblemReason;
    launches: readonly ProblemLaunch[];
    jobs: readonly Job[];
    snapshotAt: string;
    children: ReactNode;
}): ReactNode {
    const [chosen, setChosen] = useState(launches[0].id);
    const launch = launches.find(({ id }) => id === chosen) ?? launches[0];
    const { label, help } = problemReasons[reason];
    return (
        <DetailDialog
            trigger={
                <button
                    type="button"
                    className="text-muted-foreground flex cursor-pointer items-center gap-1 text-left text-xs outline-none after:absolute after:inset-0 after:rounded-lg"
                >
                    {children}
                    <Icon name="chevron-right" size={10} />
                </button>
            }
        >
            <header className="space-y-1.5 pr-10">
                <p className="eyebrow">Runner problem</p>
                <DialogTitle className="text-2xl leading-tight">{label}</DialogTitle>
                <DialogDescription>{help}</DialogDescription>
            </header>
            {launches.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span id={`${reason}-launch`} className="text-muted-foreground">
                        {quantity(launches.length, 'runner')} in this period
                    </span>
                    <Select value={launch.id} onValueChange={setChosen}>
                        <SelectTrigger aria-labelledby={`${reason}-launch`} className="bg-card max-w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {launches.map((own) => (
                                <SelectItem key={own.id} value={own.id}>
                                    <RelativeTime value={own.launchedAt} since={snapshotAt} /> · {own.repository}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
            <ProblemDetails launch={launch} job={jobs.find(({ id }) => id === launch.jobId)} snapshotAt={snapshotAt} />
        </DetailDialog>
    );
}

export function RunnerProblems({ records, jobs, snapshotAt }: { records: Records; jobs: readonly Job[]; snapshotAt: string }): ReactNode {
    const problems = records.launches.filter(isProblem).reverse();
    return (
        <Card role="region" aria-labelledby="problems-title" className="min-w-0">
            <CardHeader>
                <CardTitle className="section-title">
                    <h2 id="problems-title">Runner problems</h2>
                </CardTitle>
                <p className="text-muted-foreground flex items-center gap-1 text-xs">
                    Cost of runner problems:
                    <strong className="text-foreground font-semibold tabular-nums">{money(totalCost(problems, snapshotAt))}</strong>
                    <Help field="cost of runner problems">{problemCostHelp}</Help>
                </p>
                <CardAction>
                    <GitHubLink href={futureRunnerTroubleshootingDocsUrl} className="text-xs">
                        How to fix runner problems
                    </GitHubLink>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
                <dl className="grid flex-1 grid-cols-2 auto-rows-fr gap-2">
                    {(Object.keys(problemReasons) as ProblemReason[]).map((key) => {
                        const matching = problems.filter((launch) => launch.stopReason === key);
                        const { label } = problemReasons[key];
                        return (
                            <div
                                key={key}
                                className="bg-muted has-[button:focus-visible]:ring-ring has-[button]:hover:bg-accent relative flex flex-col justify-between rounded-lg p-2.5 transition-colors has-[button:focus-visible]:ring-2 last:col-span-2"
                            >
                                <dt className="text-muted-foreground text-xs">
                                    {matching.length ? (
                                        <ReasonDialog reason={key} launches={matching} jobs={jobs} snapshotAt={snapshotAt}>
                                            {label}
                                        </ReasonDialog>
                                    ) : (
                                        label
                                    )}
                                </dt>
                                <dd className="mt-1 text-xl font-semibold tabular-nums">{formatCount(matching.length)}</dd>
                                <dd className="text-muted-foreground text-xs tabular-nums">{money(totalCost(matching, snapshotAt))}</dd>
                            </div>
                        );
                    })}
                </dl>
            </CardContent>
        </Card>
    );
}
