import type { ReactNode } from 'react';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Progress } from '~/components/ui/progress';
import { duration, secondsBetween } from '~/lib/jobs';
import { cn } from '~/lib/utils';
import { runKey, type RunnerState, type Snapshot } from '~/lib/activity';

const states: Record<RunnerState, { label: string; tone: string }> = {
    starting: { label: 'Starting', tone: 'bg-secondary text-secondary-foreground' },
    waiting: { label: 'Waiting for job', tone: 'bg-warning-surface text-warning' },
    running: { label: 'Running', tone: 'bg-success-surface text-success' },
    stopping: { label: 'Stopping', tone: 'bg-secondary text-muted-foreground' },
};

const row = 'flex w-full flex-col items-stretch gap-2 px-2 py-3 text-left';

export function LiveRunners({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { liveRunners, launches, jobs, runs, limits, snapshotAt } = snapshot;
    const live = liveRunners.map(({ launchId, state }) => {
        const launch = launches.find((item) => item.id === launchId)!;
        return { launch, state, job: jobs.find((item) => item.id === launch.jobId) };
    });
    const queued = jobs.filter((job) => job.status === 'queued' && !live.some((runner) => runner.launch.jobId === job.id));
    return (
        <Card role="region" aria-labelledby="live-title" className="min-w-0 gap-3 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 sm:px-5">
                <div>
                    <p className="eyebrow">Right now</p>
                    <CardTitle className="mt-2 text-xl">
                        <h2 id="live-title">Live runners</h2>
                    </CardTitle>
                </div>
                <Badge variant="outline" className="text-muted-foreground font-mono">
                    {live.length} live · limit {limits.concurrent} · {queued.length} queued
                </Badge>
            </CardHeader>
            <CardContent className="px-4 sm:px-5">
                <ul className="grid gap-x-6 md:grid-cols-2">
                    {live.map(({ launch, state, job }) => {
                        const elapsed = secondsBetween(launch.launchedAt, snapshotAt);
                        const left = Math.floor((limits.lifetime * 60 - elapsed) / 60);
                        const used = (elapsed / (limits.lifetime * 60)) * 100;
                        const content = (
                            <>
                                <span className="flex flex-wrap items-center justify-between gap-2">
                                    <Badge variant="secondary" className={cn('rounded-full', states[state].tone)}>
                                        {states[state].label}
                                    </Badge>
                                    <span className="text-muted-foreground text-xs font-normal tabular-nums">
                                        {duration(elapsed)} · {left} min left
                                    </span>
                                </span>
                                <span className="flex items-center gap-1.5 text-sm whitespace-normal">
                                    <span className="min-w-0 wrap-anywhere">
                                        {launch.claimedAt ? `${job!.repository} · ${job!.name}` : `Launched for ${launch.repository}`}
                                    </span>
                                    {launch.claimedAt && <Icon name="chevron-right" size={10} className="text-muted-foreground shrink-0" />}
                                </span>
                                <Progress
                                    value={used}
                                    aria-label={`${Math.round(used)}% of the ${limits.lifetime} minute lifetime used`}
                                    indicatorClassName={cn(used >= 75 && 'bg-(--chart-warning)')}
                                />
                            </>
                        );
                        return (
                            <li key={launch.id} className="border-b">
                                {launch.claimedAt ? (
                                    <JobDialog
                                        job={job!}
                                        pullRequest={runs[runKey(job!)].pullRequest}
                                        launch={launch}
                                        snapshotAt={snapshotAt}
                                        trigger={
                                            <Button variant="ghost" className={cn(row, 'h-auto')}>
                                                {content}
                                            </Button>
                                        }
                                    />
                                ) : (
                                    <div className={cn(row, 'font-medium')}>{content}</div>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <ul aria-label="Queued jobs" className="mt-3 space-y-2">
                    {queued.map((job) => (
                        <li
                            key={job.id}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-dashed px-3 py-2.5 text-sm"
                        >
                            <span className="min-w-0 wrap-anywhere">
                                {job.repository} · {job.name}
                            </span>
                            <span className="text-muted-foreground text-xs">
                                Waiting for a free slot · {duration(secondsBetween(job.createdAt, snapshotAt))}
                            </span>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
}
