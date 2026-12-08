import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { GraphJobs } from '~/components/dashboard/graph-jobs';
import { StateGlyph } from '~/components/dashboard/graph-status';
import { JobPanel } from '~/components/dashboard/job-panel';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { jobsOf, RunHeader } from '~/components/dashboard/run-header';
import { GraphSkeleton, RunHeaderSkeleton, RunSkeleton } from '~/components/dashboard/skeletons';
import { Card, CardContent } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import type { RunRecords } from '~/lib/activity';
import { displayState, preferredJob, runState, stateLabels, type RunGraph } from '~/lib/graph';
import { runGraphQuery, runWorkflowsQuery } from '~/lib/run-graph';
import { runSearchSchema } from '~/lib/search';
import { runRecordsQuery } from '~/lib/snapshot';

const RunGraphCanvas = lazy(() => import('~/components/dashboard/run-graph'));

export const Route = createFileRoute('/_owner/runs/$repoId/$runId')({
    ssr: false,
    params: {
        parse: ({ repoId, runId }) => ({ repoId: Number(repoId), runId: Number(runId) }),
        stringify: ({ repoId, runId }) => ({ repoId: `${repoId}`, runId: `${runId}` }),
    },
    validateSearch: runSearchSchema,
    component: Run,
    pendingComponent: () => (
        <Shell>
            <RunSkeleton selected={false} />
        </Shell>
    ),
});

const tab =
    'text-muted-foreground min-h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent bg-transparent px-1 data-[state=active]:border-brand data-[state=active]:bg-transparent data-[state=active]:shadow-none';

function Run(): ReactNode {
    const { repoId, runId } = Route.useParams();
    const { data, error } = useQuery(runGraphQuery(repoId, runId));
    const { data: snapshot } = useQuery(runRecordsQuery(repoId, runId));
    const { data: workflows } = useQuery(runWorkflowsQuery(repoId, runId));
    const navigate = Route.useNavigate();
    const current = data && displayState(runState(data.run, jobsOf(data)));
    const search = Route.useSearch();
    const tabbed = workflows && workflows.length > 1;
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
            <div className="space-y-3">
                <Link to="/" className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4">
                    <Icon name="chevron-left" size={11} />
                    Dashboard
                </Link>
                <Tabs
                    value={`${runId}`}
                    onValueChange={(value) => void navigate({ to: '/runs/$repoId/$runId', params: { repoId, runId: Number(value) }, search: {} })}
                    className="gap-4 sm:gap-5"
                >
                    {(data || tabbed) && (
                        <Card className="gap-0 overflow-hidden py-0">
                            {data ? <RunHeader graph={data} repoId={repoId} /> : <RunHeaderSkeleton />}
                            {tabbed && (
                                <TabsList aria-label="Workflows on this commit" className="relative gap-5 overflow-x-auto border-t px-4 sm:px-5">
                                    {workflows.map((workflow) => {
                                        const state = (workflow.runId === runId && current) || workflow.state;
                                        return (
                                            <TabsTrigger key={workflow.runId} value={`${workflow.runId}`} className={tab}>
                                                {state && <StateGlyph state={state} />}
                                                {workflow.name}
                                                {state && <span className="sr-only">, {stateLabels[state]}</span>}
                                            </TabsTrigger>
                                        );
                                    })}
                                </TabsList>
                            )}
                        </Card>
                    )}
                    <TabsContent value={`${runId}`} className="space-y-4 sm:space-y-5">
                        {view}
                    </TabsContent>
                </Tabs>
            </div>
        </Shell>
    );
}

function RunView({ graph, snapshot }: { graph: RunGraph; snapshot: RunRecords | undefined }): ReactNode {
    const { pullRequest, nodes, unplaced, reason } = graph;
    const { repoId } = Route.useParams();
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    const select = (next: { node?: string; job?: number }) => void navigate({ search: next, replace: true, resetScroll: false });
    const node = nodes.find(({ id, jobs }) => (search.job ? jobs.some((job) => job.id === search.job) : id === search.node));
    const chosen = [...(node?.jobs ?? []), ...unplaced].find(({ id }) => id === search.job);
    const [opened, setOpened] = useState<{ node: string; job: number | undefined }>();
    if (node && opened?.node !== node.id) setOpened({ node: node.id, job: preferredJob(node.jobs)?.id });
    const job = chosen ?? node?.jobs.find(({ id }) => id === opened?.job) ?? (node && preferredJob(node.jobs));
    return (
        <>
            {reason && <p className="bg-warning-surface text-warning rounded-lg p-3 text-sm">{reason}</p>}
            {reason && <PermissionProblem only={['contents']} />}
            {nodes.length > 0 && (
                <Suspense fallback={<GraphSkeleton />}>
                    <RunGraphCanvas
                        nodes={nodes}
                        selected={node?.id}
                        selectedJob={job}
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
                        <GraphJobs jobs={unplaced} selected={chosen?.id} onSelect={(id) => select(id === search.job ? {} : { job: id })} />
                    </CardContent>
                </Card>
            )}
        </>
    );
}
