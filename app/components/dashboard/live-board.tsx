import { useRef, useState, type ReactNode } from 'react';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { Link } from '@tanstack/react-router';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Help } from '~/components/dashboard/job-field';
import { StatusDot } from '~/components/dashboard/status-dot';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Progress } from '~/components/ui/progress';
import { duration, quantity, runtime, runUrl, secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';
import {
    boardRuns,
    claimedLaunches,
    idleRunners,
    result,
    runKey,
    type BoardRow,
    type PullRequest,
    type QueueState,
    type Snapshot,
} from '~/lib/activity';

const queueCopy: Record<QueueState, { label: string; help: string | null }> = {
    starting: { label: 'Runner starting', help: null },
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

const dots: Record<QueueState | 'running', string> = {
    running: 'bg-success',
    starting: 'bg-(--chart-warning)',
    waiting: 'bg-muted-foreground/40',
    paused: 'bg-muted-foreground/40',
    dropped: 'bg-muted-foreground/40',
};

const collapseFinishedAbove = 3;

const presence = { layout: 'position', initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 } } as const;

type JobRowProps = BoardRow & { now: string; lifetime: number; onOpen: (jobId: number, trigger: HTMLElement) => void };

function JobRow({ job, launch, state, now, lifetime, onOpen }: JobRowProps): ReactNode {
    const succeeded = result(job, launch) === 'Succeeded';
    const ran = runtime(job, now);
    const queue = state === 'running' || state === 'finished' ? null : queueCopy[state];
    const used = state === 'running' ? (secondsBetween(launch!.launchedAt, now) / (lifetime * 60)) * 100 : 0;
    return (
        <div className="flex items-center gap-1">
            <Button
                variant="ghost"
                className="h-auto min-h-11 min-w-0 flex-1 flex-col items-stretch gap-1.5 px-2 py-2 text-left whitespace-normal"
                onClick={(event) => onOpen(job.id, event.currentTarget)}
            >
                <span className="flex items-center gap-2">
                    {state === 'finished' ? (
                        <Icon name={succeeded ? 'check' : 'xmark'} size={12} className={succeeded ? 'text-success' : 'text-destructive'} />
                    ) : (
                        <StatusDot className={dots[state]} ping={state === 'running' || state === 'starting'} />
                    )}
                    <span className="min-w-0 flex-1 wrap-anywhere">{job.name}</span>
                    <span className="text-muted-foreground text-right text-xs font-normal tabular-nums">
                        {queue && `${queue.label} · ${duration(secondsBetween(job.createdAt, now))}`}
                        {state === 'running' && (
                            <>
                                <span className="sr-only">Running · </span>
                                <span className="font-mono">{job.profile}</span> · {duration(ran!)}
                            </>
                        )}
                        {state === 'finished' && (
                            <>
                                {result(job, launch)}
                                {ran !== null && ` · ${duration(ran)}`}
                            </>
                        )}
                    </span>
                </span>
                {state === 'running' && (
                    <Progress
                        value={used}
                        aria-label={`${Math.round(used)}% of the ${lifetime} minute lifetime used`}
                        indicatorClassName={cn(used >= 75 && 'bg-(--chart-warning)')}
                    />
                )}
            </Button>
            {queue?.help && <Help field={queue.label}>{queue.help}</Help>}
        </div>
    );
}

function External({ href, label }: { href: string; label: string }): ReactNode {
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            className="text-muted-foreground hover:text-foreground shrink-0 p-1"
        >
            <Icon name="arrow-up-right-from-square" size={11} />
        </a>
    );
}

type RunCardProps = Omit<JobRowProps, keyof BoardRow> & { rows: BoardRow[]; pullRequest: PullRequest | undefined };

function RunCard({ rows, pullRequest, ...row }: RunCardProps): ReactNode {
    const { job } = rows[0];
    const finished = rows.filter(({ state }) => state === 'finished');
    const collapsed = finished.length > collapseFinishedAbove;
    const shown = collapsed ? rows.filter(({ state }) => state !== 'finished') : rows;
    const failed = finished.filter((item) => ['Job failed', 'Runner problem'].includes(result(item.job, item.launch))).length;
    return (
        <Card className="gap-2 py-3 shadow-none">
            <div className="min-w-0 space-y-1 px-4 text-sm">
                <h3 className="flex items-center gap-2 font-semibold">
                    <Link
                        to="/runs/$repoId/$runId"
                        params={{ repoId: job.repoId, runId: job.runId }}
                        className="min-w-0 wrap-anywhere underline-offset-4 hover:underline"
                    >
                        {job.workflowName}
                    </Link>
                    <External href={runUrl(job)} label={`View ${job.workflowName} run on GitHub`} />
                </h3>
                <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs">
                    <RepositoryLink repository={job.repository} /> · <BranchLink repository={job.repository} branch={job.branch} /> ·{' '}
                    <CommitLink repository={job.repository} sha={job.headSha} />
                </p>
                {pullRequest && (
                    <p className="flex flex-wrap items-center gap-x-2 text-xs">
                        <PullRequestLink repository={job.repository} number={pullRequest.number} />
                        <Link
                            to="/runs/$repoId/$runId"
                            params={{ repoId: job.repoId, runId: job.runId }}
                            className="min-w-0 wrap-anywhere underline-offset-4 hover:underline"
                        >
                            {pullRequest.title}
                        </Link>
                    </p>
                )}
            </div>
            <ul className="relative px-2">
                <AnimatePresence initial={false}>
                    {shown.map((item) => (
                        <motion.li key={item.job.id} {...presence}>
                            <JobRow {...item} {...row} />
                        </motion.li>
                    ))}
                    {collapsed && (
                        <motion.li key="finished" {...presence} className="text-muted-foreground px-2 py-2 text-xs">
                            {quantity(finished.length, 'finished job')}
                            {failed > 0 && ` · ${failed} failed`}
                        </motion.li>
                    )}
                </AnimatePresence>
            </ul>
        </Card>
    );
}

export function LiveBoard({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { jobs, launches, runs, limits } = snapshot;
    const now = useNow(snapshot.snapshotAt);
    const [picked, setPicked] = useState<number | null>(null);
    const trigger = useRef<HTMLElement>(null);
    const cards = boardRuns(snapshot, now);
    const states = cards.flat().map(({ state }) => state);
    const running = states.filter((state) => state === 'running').length;
    const pending = states.filter((state) => state !== 'running' && state !== 'finished').length;
    const idle = idleRunners(snapshot, cards.flat());
    const job = jobs.find(({ id }) => id === picked);
    const open = (jobId: number, element: HTMLElement) => {
        trigger.current = element;
        setPicked(jobId);
    };
    return (
        <Card role="region" aria-labelledby="live-title" className="min-w-0 gap-3 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 sm:px-5">
                <div>
                    <p className="eyebrow">Right now</p>
                    <CardTitle className="mt-2 text-xl">
                        <h2 id="live-title">Live board</h2>
                    </CardTitle>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                    {idle > 0 && (
                        <p className="text-muted-foreground flex items-center gap-1 text-xs">
                            {quantity(idle, 'idle runner')} holding a slot
                            <Help field="idle runners">
                                Runners counted against the concurrent limit with no job on this board: booting or waiting with no queued job to take,
                                or stopping.
                            </Help>
                        </p>
                    )}
                    <Badge variant="outline" className="text-muted-foreground font-mono">
                        {running} running · {pending} pending · limit {limits.concurrent}
                    </Badge>
                </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5">
                {cards.length === 0 && <p className="text-muted-foreground py-6 text-sm">No running or pending jobs.</p>}
                <MotionConfig reducedMotion="user">
                    <ul className="relative grid items-start gap-3 md:grid-cols-2">
                        <AnimatePresence initial={false} mode="popLayout">
                            {cards.map((rows) => {
                                const key = runKey(rows[0].job);
                                return (
                                    <motion.li key={key} {...presence} className="min-w-0">
                                        <RunCard rows={rows} pullRequest={runs[key].pullRequest} now={now} lifetime={limits.lifetime} onOpen={open} />
                                    </motion.li>
                                );
                            })}
                        </AnimatePresence>
                    </ul>
                </MotionConfig>
            </CardContent>
            {job && (
                <JobDialog
                    key={job.id}
                    job={job}
                    pullRequest={runs[runKey(job)].pullRequest}
                    launch={claimedLaunches(launches).get(job.id)}
                    snapshotAt={now}
                    open
                    onOpenChange={(next) => !next && setPicked(null)}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        trigger.current?.focus({ preventScroll: true });
                    }}
                />
            )}
        </Card>
    );
}
