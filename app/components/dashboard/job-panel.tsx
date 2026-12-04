import { lazy, Suspense, useState, type ReactNode } from 'react';
import { EstimateBar } from '~/components/dashboard/estimate-bar';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { LogSkeleton } from '~/components/dashboard/skeletons';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { claimedLaunches, conclusions, type PullRequest, type Snapshot } from '~/lib/activity';
import { profileText } from '~/lib/cloudflare';
import { progressOf, progressText } from '~/lib/estimate';
import type { GraphJob, GraphNode } from '~/lib/graph';
import { duration, secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';

const JobLog = lazy(() => import('~/components/dashboard/job-log'));

type Context = { repoId: number; snapshot: Snapshot | undefined; pullRequest: PullRequest | undefined };

const failed = ({ conclusion }: GraphJob) => conclusion !== null && conclusions[conclusion] === 'Job failed';

const preferred = (jobs: readonly GraphJob[]) => jobs.find(failed) ?? jobs.find(({ status }) => status === 'in_progress') ?? jobs[0];

function elapsed({ startedAt, completedAt }: { startedAt: string | null; completedAt: string | null }, now: string) {
    return startedAt ? ` · ${duration(Math.max(0, secondsBetween(startedAt, completedAt ?? now)))}` : '';
}

function JobPane({ job, repoId, snapshot, pullRequest }: Context & { job: GraphJob }): ReactNode {
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(opened);
    const record = snapshot?.jobs.find(({ id, runnerName }) => id === job.id && runnerName);
    const finished = job.status === 'completed';
    const progress =
        job.status === 'in_progress' && job.estimate && job.startedAt
            ? progressOf(Math.max(0, secondsBetween(job.startedAt, now)), job.estimate)
            : undefined;
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <GraphStatus status={job.status} conclusion={job.conclusion} />
                <div className="min-w-0 flex-1">
                    <h3 className="font-semibold wrap-anywhere">{job.name}</h3>
                    <p className="text-muted-foreground text-xs wrap-anywhere tabular-nums">
                        {stateLabel(job)}
                        {elapsed(job, now)}
                        {record ? ` · ${profileText(record.profile)} · ${record.runnerName}` : job.runnerName && ` · ${job.runnerName}`}
                    </p>
                </div>
                {record && (
                    <JobDialog
                        job={record}
                        pullRequest={pullRequest}
                        launch={claimedLaunches(snapshot!.launches).get(record.id)}
                        snapshotAt={snapshot!.snapshotAt}
                        trigger={
                            <Button variant="outline" size="sm">
                                Details
                            </Button>
                        }
                    />
                )}
                <Button asChild variant="outline" size="sm">
                    <a href={job.htmlUrl} target="_blank" rel="noopener noreferrer">
                        {finished ? 'View on GitHub' : 'Open live log on GitHub'}
                        <Icon name="arrow-up-right-from-square" size={12} />
                    </a>
                </Button>
            </div>
            {progress && (
                <div className="space-y-1">
                    {progress.kind !== 'learning' && <p className="text-muted-foreground text-xs tabular-nums">{progressText(progress)}</p>}
                    <EstimateBar progress={progress} />
                </div>
            )}
            {job.steps.length > 0 && (
                <ol aria-label="Steps" className="space-y-1 text-sm">
                    {job.steps.map((step) => (
                        <li key={step.number} className="flex items-center gap-2">
                            <GraphStatus status={step.status} conclusion={step.conclusion} />
                            <span className="min-w-0 flex-1 truncate" title={step.name}>
                                {step.name}
                            </span>
                            <span className="text-muted-foreground text-xs tabular-nums">
                                {stateLabel(step)}
                                {elapsed(step, now)}
                            </span>
                        </li>
                    ))}
                </ol>
            )}
            {!finished && <p className="text-muted-foreground text-sm">The full log appears here when the job finishes.</p>}
            {job.conclusion === 'skipped' && <p className="text-muted-foreground text-sm">Skipped jobs have no log.</p>}
            {finished && job.conclusion !== 'skipped' && (
                <Suspense fallback={<LogSkeleton />}>
                    <JobLog key={job.id} repoId={repoId} jobId={job.id} failed={failed(job)} />
                </Suspense>
            )}
        </div>
    );
}

type JobPanelProps = Context & {
    node: GraphNode | undefined;
    job: GraphJob | undefined;
    jobId: number | undefined;
    onSelect: (jobId: number) => void;
    onClose: () => void;
};

export function JobPanel({ node, job, jobId, onSelect, onClose, ...context }: JobPanelProps): ReactNode {
    const earlier = context.snapshot?.jobs.find(({ id }) => id === jobId);
    const jobs = node?.jobs ?? [];
    const [initial] = useState(() => preferred(jobs)?.id);
    const shown = job ?? jobs.find(({ id }) => id === initial) ?? preferred(jobs);
    const grouped = node && node.kind !== 'job' && jobs.length > 0;
    return (
        <Card
            ref={(card) => card?.scrollIntoView({ block: 'nearest' })}
            role="region"
            aria-label="Selected job"
            className="scroll-mb-4 gap-3 py-4 shadow-none"
        >
            <CardContent className="space-y-3 px-4">
                <div className="flex items-start justify-between gap-3">
                    <h2 className="font-semibold wrap-anywhere">{node?.name ?? 'Job'}</h2>
                    <Button variant="ghost" size="icon-sm" aria-label="Close job panel" onClick={onClose}>
                        <Icon name="xmark" size={14} />
                    </Button>
                </div>
                {grouped ? (
                    <Tabs value={`${shown!.id}`} onValueChange={(value) => onSelect(Number(value))}>
                        <TabsList className="flex-wrap">
                            {jobs.map((child) => (
                                <TabsTrigger key={child.id} value={`${child.id}`}>
                                    <GraphStatus status={child.status} conclusion={child.conclusion} />
                                    {child.name}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                        <TabsContent value={`${shown!.id}`}>
                            <JobPane key={shown!.id} job={shown!} {...context} />
                        </TabsContent>
                    </Tabs>
                ) : shown ? (
                    <JobPane key={shown.id} job={shown} {...context} />
                ) : (
                    <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
                        <p>
                            {node
                                ? 'GitHub has not listed a job for this step of the workflow.'
                                : 'That job is not part of the latest attempt of this run.'}
                        </p>
                        {!node && earlier && (
                            <JobDialog
                                job={earlier}
                                pullRequest={context.pullRequest}
                                launch={claimedLaunches(context.snapshot!.launches).get(earlier.id)}
                                snapshotAt={context.snapshot!.snapshotAt}
                                trigger={
                                    <Button variant="outline" size="sm">
                                        Details of {earlier.name}
                                    </Button>
                                }
                            />
                        )}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
