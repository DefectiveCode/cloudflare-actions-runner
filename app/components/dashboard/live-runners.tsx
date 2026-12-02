import type { ReactNode } from 'react';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Help } from '~/components/dashboard/job-field';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Progress } from '~/components/ui/progress';
import { duration, secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';
import { runKey, type RunnerState, type Snapshot } from '~/lib/activity';

const states: Record<RunnerState, { label: string; tone: string }> = {
    starting: { label: 'Starting', tone: 'bg-secondary text-secondary-foreground' },
    waiting: { label: 'Waiting for job', tone: 'bg-warning-surface text-warning' },
    running: { label: 'Running', tone: 'bg-success-surface text-success' },
    stopping: { label: 'Stopping', tone: 'bg-secondary text-muted-foreground' },
};

const queueStates = {
    waiting: { label: 'Waiting for a free slot', help: null },
    paused: {
        label: 'Paused after repeated runner failures',
        help: 'Launches for this label are paused until a runner succeeds or settings are saved. One probe runner is tried every 5 minutes.',
    },
    dropped: {
        label: 'No longer retried',
        help: 'Runners for this job kept going unclaimed past the retry limit, so it no longer launches new ones.',
    },
};

const row = 'flex w-full flex-col items-stretch gap-2 px-2 py-3 text-left';

export function LiveRunners({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { liveRunners, launches, jobs, runs, limits, stalled } = snapshot;
    const now = useNow(snapshot.snapshotAt);
    const live = liveRunners.map(({ launchId, state }) => {
        const launch = launches.find((item) => item.id === launchId)!;
        return { launch, state, job: jobs.find((item) => item.id === launch.jobId) };
    });
    const queued = jobs.filter((job) => job.status === 'queued' && !live.some((runner) => runner.launch.jobId === job.id));
    const queueState = ({ id, repository, label }: (typeof queued)[number]) => {
        if (stalled.some((entry) => entry.jobId === id)) return queueStates.dropped;
        const paused = stalled.some((entry) => entry.jobId === null && entry.repository === repository && entry.label === label);
        return paused ? queueStates.paused : queueStates.waiting;
    };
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
                {live.length === 0 && queued.length === 0 && <p className="text-muted-foreground py-6 text-sm">No live runners or queued jobs.</p>}
                <ul className="grid gap-x-6 md:grid-cols-2">
                    {live.map(({ launch, state, job }) => {
                        const elapsed = secondsBetween(launch.launchedAt, now);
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
                                        snapshotAt={now}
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
                    {queued.map((job) => {
                        const { label, help } = queueState(job);
                        return (
                            <li
                                key={job.id}
                                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-dashed px-3 py-2.5 text-sm"
                            >
                                <span className="min-w-0 wrap-anywhere">
                                    {job.repository} · {job.name}
                                </span>
                                <span className="text-muted-foreground flex items-center gap-1 text-xs">
                                    {label} · {duration(secondsBetween(job.createdAt, now))}
                                    {help && <Help field={label}>{help}</Help>}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </CardContent>
        </Card>
    );
}
