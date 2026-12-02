import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { DetailDialog } from '~/components/dashboard/detail-dialog';
import { GraphJobs, type JobList } from '~/components/dashboard/graph-jobs';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { claimedLaunches, historyPeriod, type Snapshot } from '~/lib/activity';
import type { RunGraph } from '~/lib/graph';
import { pullRequestUrl, quantity } from '~/lib/jobs';
import { runGraphQuery } from '~/lib/run-graph';
import { snapshotQuery } from '~/lib/snapshot';

const RunGraphCanvas = lazy(() => import('~/components/dashboard/run-graph'));

export const Route = createFileRoute('/_owner/runs/$repoId/$runId')({
    ssr: false,
    params: {
        parse: ({ repoId, runId }) => ({ repoId: Number(repoId), runId: Number(runId) }),
        stringify: ({ repoId, runId }) => ({ repoId: `${repoId}`, runId: `${runId}` }),
    },
    component: Run,
});

function Run(): ReactNode {
    const { repoId, runId } = Route.useParams();
    const { data, error } = useQuery(runGraphQuery(repoId, runId));
    const { data: snapshot } = useQuery(snapshotQuery(historyPeriod));
    return (
        <Shell>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4">
                <Icon name="chevron-left" size={11} />
                Dashboard
            </Link>
            {data ? (
                <RunView key={data.run.id} graph={data} snapshot={snapshot} />
            ) : (
                <p role="status" className="text-muted-foreground py-6 text-sm">
                    {error ? error.message : 'Loading the run…'}
                </p>
            )}
        </Shell>
    );
}

function RunView({ graph, snapshot }: { graph: RunGraph; snapshot: Snapshot | undefined }): ReactNode {
    const { repository, run, pullRequest, nodes, unplaced, reason } = graph;
    const [nodeId, setNodeId] = useState<string | null>(null);
    const [jobId, setJobId] = useState<number | null>(null);
    const node = nodes.find(({ id }) => id === nodeId);
    const job = snapshot?.jobs.find(({ id, runnerName }) => id === jobId && runnerName);
    const details: JobList['details'] = ({ id }) =>
        snapshot?.jobs.some((record) => record.id === id && record.runnerName) ? () => setJobId(id) : undefined;
    return (
        <>
            <header className="space-y-1.5">
                <p className="eyebrow">Workflow run{run.attempt > 1 && ` / Attempt ${run.attempt}`}</p>
                <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">{run.workflow}</h1>
                <p className="flex items-center gap-2 text-sm">
                    <GraphStatus status={run.status} conclusion={run.conclusion} />
                    {stateLabel(run)}
                    <span className="text-muted-foreground wrap-anywhere">· {run.title}</span>
                </p>
                <p className="text-muted-foreground text-xs wrap-anywhere">
                    {repository} · {run.branch} · <span className="font-mono">{run.sha.slice(0, 7)}</span>
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {pullRequest && (
                        <a
                            href={pullRequestUrl(repository, pullRequest.number)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 wrap-anywhere underline underline-offset-4"
                        >
                            #{pullRequest.number} {pullRequest.title}
                            <Icon name="arrow-up-right-from-square" size={11} />
                        </a>
                    )}
                    <a
                        href={run.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 underline underline-offset-4"
                    >
                        View run on GitHub
                        <Icon name="arrow-up-right-from-square" size={11} />
                    </a>
                </div>
            </header>
            {reason && <p className="bg-warning-surface text-warning rounded-lg p-3 text-sm">{reason}</p>}
            {nodes.length > 0 && (
                <Suspense fallback={<div className="bg-muted/40 h-[min(60dvh,32rem)] rounded-xl border" />}>
                    <RunGraphCanvas nodes={nodes} onOpen={setNodeId} />
                </Suspense>
            )}
            {unplaced.length > 0 && (
                <Card className="gap-2 py-4 shadow-none">
                    <CardContent className="px-4">
                        <h2 className="mb-1 font-semibold">{reason ? 'Jobs' : 'Jobs not on the graph'}</h2>
                        <GraphJobs jobs={unplaced} details={details} />
                    </CardContent>
                </Card>
            )}
            {node && (
                <DetailDialog open onOpenChange={(open) => !open && setNodeId(null)}>
                    <header className="space-y-1.5 pr-10">
                        <DialogTitle className="text-xl leading-tight wrap-anywhere">{node.name}</DialogTitle>
                        <DialogDescription>
                            {stateLabel(node)} · {quantity(node.jobs.length, 'job')}
                        </DialogDescription>
                    </header>
                    {node.jobs.length ? (
                        <GraphJobs jobs={node.jobs} details={details} />
                    ) : (
                        <p className="text-muted-foreground text-sm">GitHub has not listed a job for this step of the workflow.</p>
                    )}
                </DetailDialog>
            )}
            {job && (
                <JobDialog
                    job={job}
                    pullRequest={pullRequest}
                    launch={claimedLaunches(snapshot!.launches).get(job.id)}
                    snapshotAt={snapshot!.snapshotAt}
                    runLink={false}
                    open
                    onOpenChange={(open) => !open && setJobId(null)}
                />
            )}
        </>
    );
}
