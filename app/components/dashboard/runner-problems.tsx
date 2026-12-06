import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitHubLink, RepositoryLink } from '~/components/app/github-link';
import { DetailDialog, Section } from '~/components/dashboard/detail-dialog';
import { Field, Help, Truncated } from '~/components/dashboard/job-field';
import { RunnerOutputView } from '~/components/dashboard/runner-output';
import { LogSkeleton } from '~/components/dashboard/skeletons';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { cost, costHelp, isProblem, problemReasons, totalCost, type ProblemLaunch, type ProblemReason, type Records } from '~/lib/activity';
import { instanceSpec, profileText } from '~/lib/cloudflare';
import { useDates } from '~/lib/dates';
import { secondsBetween } from '~/lib/jobs';
import type { Job } from '~/lib/proof';
import { futureRunnerTroubleshootingDocsUrl } from '~/lib/pages';
import { isUpdating } from '~/lib/updating';
import { runnerOutputQuery } from '~/lib/snapshot';
import { duration, formatCount, money } from '~/lib/format';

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

function ProblemDialog({ launch, job, snapshotAt }: { launch: ProblemLaunch; job: Job | undefined; snapshotAt: string }): ReactNode {
    const reason = problemReasons[launch.stopReason];
    const { shortDate, clock, dateTime } = useDates();
    return (
        <DetailDialog
            trigger={
                <Button variant="ghost" className="h-auto min-h-14 w-full justify-between gap-3 px-2 py-2 text-left whitespace-normal">
                    <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">
                            {reason.label}
                            <Icon name="chevron-right" size={10} className="text-muted-foreground" />
                        </span>
                        <span className="text-muted-foreground block text-xs font-normal wrap-anywhere">
                            {shortDate(launch.launchedAt)} {clock(launch.launchedAt)}
                        </span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums">{money(cost(launch, snapshotAt))}</span>
                </Button>
            }
        >
            <header className="space-y-1.5 pr-10">
                <p className="eyebrow">Runner problem</p>
                <DialogTitle className="text-2xl leading-tight">{reason.label}</DialogTitle>
                <DialogDescription>{reason.help}</DialogDescription>
            </header>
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
            <CardContent>
                <dl className="grid grid-cols-2 gap-2">
                    {(Object.keys(problemReasons) as ProblemReason[]).map((key) => {
                        const matching = problems.filter((launch) => launch.stopReason === key);
                        return (
                            <div key={key} className="bg-muted flex flex-col justify-between rounded-lg p-2.5 last:col-span-2">
                                <dt className="text-muted-foreground text-xs">{problemReasons[key].label}</dt>
                                <dd className="mt-1 text-xl font-semibold tabular-nums">{formatCount(matching.length)}</dd>
                                <dd className="text-muted-foreground text-xs tabular-nums">{money(totalCost(matching, snapshotAt))}</dd>
                            </div>
                        );
                    })}
                </dl>
                {problems.length ? (
                    <ul tabIndex={0} aria-label="Runner problem list" className="mt-2 max-h-80 divide-y overflow-y-auto">
                        {problems.map((launch) => (
                            <li key={launch.id}>
                                <ProblemDialog launch={launch} job={jobs.find((job) => job.id === launch.jobId)} snapshotAt={snapshotAt} />
                                <p className="text-muted-foreground px-2 pb-2 text-xs">
                                    <RepositoryLink repository={launch.repository} />
                                </p>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-muted-foreground py-6 text-sm">No runner problems in this period.</p>
                )}
            </CardContent>
        </Card>
    );
}
