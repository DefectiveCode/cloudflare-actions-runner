import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Segmented } from '~/components/app/segmented';
import { CommitLink, GitHubLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { Link } from '@tanstack/react-router';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Help } from '~/components/dashboard/job-field';
import { EstimateBar } from '~/components/dashboard/estimate-bar';
import { StatusDot } from '~/components/dashboard/status-dot';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { profileText } from '~/lib/cloudflare';
import { lifetimeWarning, progressOf, progressText } from '~/lib/estimate';
import { branchUrl, elapsedMs, runtime, runUrl, secondsBetween } from '~/lib/jobs';
import { forks } from '~/lib/limits';
import { useNow } from '~/lib/live';
import { useIsAdmin } from '~/lib/member';
import { pages } from '~/lib/pages';
import { cn } from '~/lib/utils';
import {
    boardGroups,
    boardShows,
    finishedLingerMs,
    result,
    type Board,
    type BoardQuery,
    type BoardRow,
    type PullRequest,
    type QueueState,
    type Snapshot,
} from '~/lib/activity';
import { duration, formatCount, quantity } from '~/lib/format';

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
    blocked: { label: 'Blocked: forked pull request', help: forks.help },
    capped: { label: 'Spending cap reached', help: null },
};

const dots: Record<QueueState | 'running', string> = {
    running: 'bg-success',
    starting: 'bg-(--chart-warning)',
    waiting: 'bg-muted-foreground/40',
    paused: 'bg-muted-foreground/40',
    dropped: 'bg-muted-foreground/40',
    blocked: 'bg-muted-foreground/40',
    capped: 'bg-muted-foreground/40',
};

const groupOptions = boardGroups.map(([value, label, short]) => {
    const text = (
        <>
            <span className="sm:hidden">{short}</span>
            <span className="max-sm:hidden">{label}</span>
        </>
    );
    return [value, text] as const;
});

const presence = { layout: 'position', initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 } } as const;

type JobRowProps = BoardRow & { now: string; lifetime: number };

function JobRow({ job, launch, state, estimate, now, lifetime, name = job.name }: JobRowProps & { name?: string }): ReactNode {
    const admin = useIsAdmin();
    const succeeded = result(job, launch) === 'Succeeded';
    const ran = runtime(job, now);
    const queue = state === 'running' || state === 'finished' ? null : queueCopy[state];
    const used = state === 'running' ? secondsBetween(launch!.launchedAt, now) / (lifetime * 60) : 0;
    const progress = state === 'running' && estimate ? progressOf(ran!, estimate) : undefined;
    const notes = [
        progress?.kind === 'over' && progressText(progress),
        used >= lifetimeWarning && `${Math.round(used * 100)}% of the ${lifetime} min runner lifetime used`,
    ].filter(Boolean);
    return (
        <div className="relative z-10">
            <div className="flex items-center gap-1">
                <Button
                    asChild
                    variant="ghost"
                    className="h-auto min-h-9 min-w-0 flex-1 flex-col items-stretch px-2 py-1.5 text-left whitespace-normal"
                >
                    <Link to="/runs/$repoId/$runId" params={{ repoId: job.repoId, runId: job.runId }} search={{ job: job.id }}>
                        <span className={cn('flex w-full items-center gap-2', queue && 'flex-wrap gap-y-0.5')}>
                            {state === 'finished' ? (
                                <Icon name={succeeded ? 'check' : 'xmark'} size={12} className={succeeded ? 'text-success' : 'text-destructive'} />
                            ) : (
                                <StatusDot className={dots[state]} ping={state === 'running' || state === 'starting'} />
                            )}
                            <span className={cn('min-w-0 flex-1 truncate', queue && 'min-w-36')} title={name}>
                                {name}
                            </span>
                            <span
                                className={cn(
                                    'text-muted-foreground truncate text-right text-xs font-normal tabular-nums',
                                    state === 'finished' ? 'max-w-[55%]' : 'flex justify-end whitespace-pre',
                                    queue ? 'ml-auto max-w-full' : state !== 'finished' && 'max-w-[72%]'
                                )}
                            >
                                {queue && <span className="truncate">{queue.label}</span>}
                                {queue && state !== 'blocked' && <span className="shrink-0"> · {duration(secondsBetween(job.createdAt, now))}</span>}
                                {state === 'running' && (
                                    <>
                                        <span className="sr-only">Running · </span>
                                        <span className="truncate font-mono" title={profileText(job.profile)}>
                                            {profileText(job.profile)}
                                        </span>
                                        <span className="shrink-0"> · {duration(ran!)}</span>
                                    </>
                                )}
                                {state === 'finished' && (
                                    <>
                                        {succeeded ? result(job, launch) : <span className="sr-only">{result(job, launch)} </span>}
                                        {ran !== null && `${succeeded ? ' · ' : ''}${duration(ran)}`}
                                    </>
                                )}
                            </span>
                        </span>
                    </Link>
                </Button>
                {queue?.help && <Help field={queue.label}>{queue.help}</Help>}
            </div>
            {state === 'blocked' && admin && (
                <Button asChild variant="link" className="h-auto min-h-6 px-2 py-0 text-xs underline">
                    <Link to={pages.limits.to} hash={`limit-${forks.name}`}>
                        Change in runner limits
                    </Link>
                </Button>
            )}
            {(progress || notes.length > 0) && (
                <div className="pointer-events-none space-y-1 px-2 pb-1">
                    {progress && <EstimateBar progress={progress} />}
                    {notes.length > 0 && (
                        <p className={cn('text-xs', used >= lifetimeWarning ? 'text-warning' : 'text-muted-foreground')}>{notes.join(' · ')}</p>
                    )}
                </div>
            )}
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
            className="text-muted-foreground hover:text-foreground relative z-10 shrink-0 p-1"
        >
            <Icon name="arrow-up-right-from-square" size={11} />
        </a>
    );
}

type RunCardProps = Omit<JobRowProps, keyof BoardRow> & {
    rows: readonly BoardRow[];
    pullRequest: PullRequest | undefined;
    group: BoardQuery['group'];
};

function RunCard({ rows, pullRequest, group, ...row }: RunCardProps): ReactNode {
    const { job } = rows[0];
    const title = group === 'job' ? job.workflowName : pullRequest?.title || job.branch;
    const workflows = new Set(rows.map((item) => item.job.workflowName)).size;
    const failed = rows.filter((item) => ['Job failed', 'Runner problem'].includes(result(item.job, item.launch))).length;
    return (
        <Card className="hover:bg-muted/60 has-[[data-primary]:focus-visible]:ring-ring relative min-h-0 flex-1 gap-2 overflow-hidden py-3 shadow-none transition-colors has-[[data-primary]:focus-visible]:ring-2">
            <div className="min-w-0 space-y-1 px-4 text-sm">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold">
                    <Link
                        to="/runs/$repoId/$runId"
                        params={{ repoId: job.repoId, runId: job.runId }}
                        data-primary
                        className="min-w-0 truncate outline-none after:absolute after:inset-0 after:rounded-xl"
                    >
                        {title}
                    </Link>
                    <External href={runUrl(job)} label={`View ${job.workflowName} run on GitHub`} />
                    {failed > 0 && <span className="text-destructive ms-auto shrink-0 text-xs tabular-nums">{`${failed} failed`}</span>}
                </h3>
                <p className="text-muted-foreground flex items-center gap-x-1.5 overflow-hidden font-mono text-[13px] whitespace-nowrap [&_a]:relative [&_a]:z-10">
                    <RepositoryLink repository={job.repository} truncate /> · <CommitLink repository={job.repository} sha={job.headSha} />
                </p>
                <p className="flex items-center gap-x-2 overflow-hidden text-xs whitespace-nowrap [&_a]:relative [&_a]:z-10">
                    {pullRequest && <PullRequestLink repository={job.repository} number={pullRequest.number} />}
                    {pullRequest && group === 'job' && <span className="min-w-0 truncate">{pullRequest.title}</span>}
                    <GitHubLink
                        href={branchUrl(job.repository, job.branch)}
                        title={job.branch}
                        className="text-muted-foreground min-w-0 font-mono text-[13px]"
                    >
                        <span className="truncate">{job.branch}</span>
                    </GitHubLink>
                </p>
            </div>
            <ul
                tabIndex={0}
                aria-label={`Jobs in ${title}`}
                className="relative z-10 min-h-0 overflow-y-auto overscroll-contain px-2 py-0.5 focus-visible:-outline-offset-2"
            >
                <AnimatePresence initial={false}>
                    {rows.map((item) => (
                        <motion.li key={item.job.id} {...presence}>
                            <JobRow {...item} {...row} name={workflows > 1 ? `${item.job.workflowName} / ${item.job.name}` : undefined} />
                        </motion.li>
                    ))}
                </AnimatePresence>
            </ul>
        </Card>
    );
}

function useScroller(content: unknown) {
    const element = useRef<HTMLUListElement>(null);
    const [edges, setEdges] = useState({ start: true, end: true });
    const measure = useCallback(() => {
        const box = element.current;
        if (!box) return;
        const start = box.scrollLeft <= 1;
        const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 1;
        setEdges((current) => (current.start === start && current.end === end ? current : { start, end }));
    }, []);
    useEffect(() => {
        const observer = new ResizeObserver(measure);
        if (element.current) observer.observe(element.current);
        measure();
        return () => observer.disconnect();
    }, [measure, content]);
    const scroll = (direction: 1 | -1) => element.current?.scrollBy({ left: direction * element.current.clientWidth * 0.9 });
    return { element, edges, measure, scroll };
}

type ScrollArrowsProps = { edges: { start: boolean; end: boolean }; onScroll: (direction: 1 | -1) => void };

function ScrollArrows({ edges, onScroll }: ScrollArrowsProps): ReactNode {
    return (
        <div className="flex gap-1">
            <Button
                variant="outline"
                size="icon"
                className="size-10.5 max-sm:w-8"
                aria-label="Scroll board left"
                disabled={edges.start}
                onClick={() => onScroll(-1)}
            >
                <Icon name="chevron-left" size={12} />
            </Button>
            <Button
                variant="outline"
                size="icon"
                className="size-10.5 max-sm:w-8"
                aria-label="Scroll board right"
                disabled={edges.end}
                onClick={() => onScroll(1)}
            >
                <Icon name="chevron-right" size={12} />
            </Button>
        </div>
    );
}

type LiveBoardProps = {
    board: Board;
    query: BoardQuery;
    snapshotAt: string;
    limits: Snapshot['limits'];
    onQuery: (query: BoardQuery) => void;
};

const empty = { all: 'No running or pending jobs.', running: 'No running jobs.', pending: 'No pending jobs.' };

export function LiveBoard({ board, query, snapshotAt, limits, onQuery }: LiveBoardProps): ReactNode {
    const onPage = (page: number) => onQuery({ ...query, page });
    const now = useNow(snapshotAt);
    const cards = board.cards.flatMap((card) => {
        const rows = card.rows.filter(({ job, state }) => state !== 'finished' || elapsedMs(job.completedAt!, now) < finishedLingerMs);
        return rows.length ? [{ ...card, rows }] : [];
    });
    const { element, edges, measure, scroll } = useScroller(board);
    const { running, pending, idle, page, pages, total } = board;
    useEffect(() => {
        element.current?.scrollTo({ left: 0, behavior: 'instant' });
    }, [element, page, query.show, query.group]);
    return (
        <Card role="region" aria-labelledby="live-title" className="min-w-0 gap-3 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 px-4 sm:px-5">
                <div className="min-w-0">
                    <p className="eyebrow">Right now</p>
                    <CardTitle className="section-title mt-2">
                        <h2 id="live-title">Live board</h2>
                    </CardTitle>
                    <ul
                        aria-label="Runner counts"
                        className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] tabular-nums"
                    >
                        <li className="flex items-center gap-1.5">
                            <StatusDot className={dots.running} />
                            {formatCount(running)} running
                        </li>
                        <li className="flex items-center gap-1.5">
                            <StatusDot className={dots.waiting} />
                            {formatCount(pending)} pending
                        </li>
                        <li>limit {formatCount(limits.concurrent)}</li>
                        {idle > 0 && (
                            <li className="flex items-center gap-1">
                                {quantity(idle, 'idle runner')} holding a slot
                                <Help field="idle runners">
                                    Runners counted against the concurrent limit with no job on this board: booting or waiting with no queued job to
                                    take, or stopping.
                                </Help>
                            </li>
                        )}
                    </ul>
                </div>
                <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-between max-sm:gap-1">
                    <Segmented
                        label="Show jobs"
                        value={query.show}
                        options={boardShows}
                        className="max-sm:*:px-1.5"
                        onChange={(show) => onQuery({ ...query, show, page: 1 })}
                    />
                    <Segmented
                        className="max-sm:*:px-1.5"
                        label="Group cards"
                        value={query.group}
                        options={groupOptions}
                        onChange={(group) => onQuery({ ...query, group, page: 1 })}
                    />
                    <ScrollArrows edges={edges} onScroll={scroll} />
                </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5">
                {cards.length === 0 && <p className="text-muted-foreground py-6 text-sm">{empty[query.show]}</p>}
                <MotionConfig reducedMotion="user">
                    <ul
                        ref={element}
                        tabIndex={0}
                        aria-label="Cards on the board"
                        onScroll={measure}
                        className="relative -m-1 flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto p-1 motion-safe:scroll-smooth"
                    >
                        <AnimatePresence initial={false} mode="popLayout">
                            {cards.map(({ key, rows, pullRequest }) => (
                                <motion.li
                                    key={key}
                                    {...presence}
                                    className={cn(
                                        'flex w-[min(22rem,88%)] shrink-0 snap-start flex-col',
                                        query.group === 'job' ? 'max-h-48' : 'max-h-[26rem]'
                                    )}
                                >
                                    <RunCard rows={rows} pullRequest={pullRequest} group={query.group} now={now} lifetime={limits.lifetime} />
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                </MotionConfig>
                {pages > 1 && (
                    <nav aria-label="Live board pages" className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <p role="status" className="text-muted-foreground text-xs tabular-nums">
                            {quantity(total, 'card')} · page {page} of {pages}
                        </p>
                        <div className="flex gap-2">
                            <Button variant="outline" className="min-h-10" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                                <Icon name="chevron-left" size={12} />
                                Previous
                            </Button>
                            <Button variant="outline" className="min-h-10" disabled={page >= pages} onClick={() => onPage(page + 1)}>
                                Next
                                <Icon name="chevron-right" size={12} />
                            </Button>
                        </div>
                    </nav>
                )}
            </CardContent>
        </Card>
    );
}
