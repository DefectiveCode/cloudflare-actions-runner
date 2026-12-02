import { lazy, Suspense, type ReactNode } from 'react';
import { BranchLink, CommitLink, RepositoryLink } from '~/components/app/github-link';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { z } from 'zod';
import { Shell } from '~/components/app/shell';
import { Artifacts } from '~/components/dashboard/artifacts';
import { GraphJobs } from '~/components/dashboard/graph-jobs';
import { GraphStatus, StateGlyph, stateLabel } from '~/components/dashboard/graph-status';
import { JobPanel } from '~/components/dashboard/job-panel';
import { GraphSkeleton, RunSkeleton } from '~/components/dashboard/skeletons';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import type { Snapshot } from '~/lib/activity';
import { displayState, runState, stateLabels, type RunGraph } from '~/lib/graph';
import { pullRequestUrl } from '~/lib/jobs';
import { runGraphQuery, runWorkflowsQuery } from '~/lib/run-graph';
import { runRecordsQuery } from '~/lib/snapshot';

const RunGraphCanvas = lazy(() => import('~/components/dashboard/run-graph'));

export const Route = createFileRoute('/_owner/runs/$repoId/$runId')({
    ssr: false,
    params: {
        parse: ({ repoId, runId }) => ({ repoId: Number(repoId), runId: Number(runId) }),
        stringify: ({ repoId, runId }) => ({ repoId: `${repoId}`, runId: `${runId}` }),
    },
    validateSearch: z.object({ node: z.coerce.string().optional(), job: z.coerce.number().optional() }),
    component: Run,
    pendingComponent: () => (
        <Shell>
            <RunSkeleton selected={false} />
        </Shell>
    ),
});

const jobsOf = ({ nodes, unplaced }: RunGraph) => [...nodes.flatMap(({ jobs }) => jobs), ...unplaced];

function Run(): ReactNode {
    const { repoId, runId } = Route.useParams();
    const { data, error } = useQuery(runGraphQuery(repoId, runId));
    const { data: snapshot } = useQuery(runRecordsQuery());
    const { data: workflows } = useQuery(runWorkflowsQuery(repoId, runId));
    const navigate = Route.useNavigate();
    const current = data && displayState(runState(data.run, jobsOf(data)));
    const search = Route.useSearch();
    const view = data ? (
        <RunView key={data.run.id} graph={data} snapshot={snapshot} />
    ) : error ? (
        <p role="status" className="text-muted-foreground py-6 text-sm">
            {error.message}
        </p>
    ) : (
        <RunSkeleton selected={search.job !== undefined || search.node !== undefined} />
    );
    return (
        <Shell>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4">
                <Icon name="chevron-left" size={11} />
                Dashboard
            </Link>
            <Tabs
                value={`${runId}`}
                onValueChange={(value) => void navigate({ to: '/runs/$repoId/$runId', params: { repoId, runId: Number(value) }, search: {} })}
            >
                <div className="min-h-10">
                    {workflows && workflows.length > 1 && (
                        <TabsList aria-label="Workflows on this commit" className="flex-wrap">
                            {workflows.map((workflow) => {
                                const state = (workflow.runId === runId && current) || workflow.state;
                                return (
                                    <TabsTrigger key={workflow.runId} value={`${workflow.runId}`}>
                                        {state && <StateGlyph state={state} />}
                                        {workflow.name}
                                        {state && <span className="sr-only">, {stateLabels[state]}</span>}
                                    </TabsTrigger>
                                );
                            })}
                        </TabsList>
                    )}
                </div>
                <TabsContent value={`${runId}`} className="space-y-4 sm:space-y-5">
                    {view}
                </TabsContent>
            </Tabs>
        </Shell>
    );
}

function RunView({ graph, snapshot }: { graph: RunGraph; snapshot: Snapshot | undefined }): ReactNode {
    const { repository, run, pullRequest, nodes, unplaced, reason } = graph;
    const state = runState(run, jobsOf(graph));
    const { repoId } = Route.useParams();
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    const select = (next: { node?: string; job?: number }) => void navigate({ search: next, replace: true, resetScroll: false });
    const node = nodes.find(({ id, jobs }) => (search.job ? jobs.some((job) => job.id === search.job) : id === search.node));
    const job = [...(node?.jobs ?? []), ...unplaced].find(({ id }) => id === search.job);
    return (
        <>
            <header className="space-y-1.5">
                <p className="eyebrow">Workflow run{run.attempt > 1 && ` / Attempt ${run.attempt}`}</p>
                <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">{run.workflow}</h1>
                <p className="flex items-center gap-2 text-sm">
                    <GraphStatus {...state} />
                    {stateLabel(state)}
                    <span className="text-muted-foreground wrap-anywhere">· {run.title}</span>
                </p>
                <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs">
                    <RepositoryLink repository={repository} /> · <BranchLink repository={repository} branch={run.branch} /> ·{' '}
                    <CommitLink repository={repository} sha={run.sha} />
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <Artifacts repoId={repoId} runId={run.id} attempt={run.attempt} completed={run.status === 'completed'} />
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
                <Suspense fallback={<GraphSkeleton />}>
                    <RunGraphCanvas
                        nodes={nodes}
                        selected={node?.id}
                        onSelect={(id) => select(id === node?.id ? {} : { node: id })}
                        onLogs={(id) => select({ node: id })}
                    />
                </Suspense>
            )}
            {(search.node !== undefined || search.job !== undefined) && (
                <JobPanel
                    key={node?.id ?? search.job}
                    node={node}
                    job={job}
                    jobId={search.job}
                    repoId={repoId}
                    snapshot={snapshot}
                    pullRequest={pullRequest}
                    onSelect={(id) => select({ job: id })}
                    onClose={() => select({})}
                />
            )}
            {unplaced.length > 0 && (
                <Card className="gap-2 py-4 shadow-none">
                    <CardContent className="px-4">
                        <h2 className="mb-1 font-semibold">{reason ? 'Jobs' : 'Jobs not on the graph'}</h2>
                        <GraphJobs jobs={unplaced} selected={job?.id} onSelect={(id) => select(id === search.job ? {} : { job: id })} />
                    </CardContent>
                </Card>
            )}
        </>
    );
}
