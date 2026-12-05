import { lazy, Suspense, useState, type ReactNode } from 'react';
import { GraphJobs } from '~/components/dashboard/graph-jobs';
import { StateGlyph } from '~/components/dashboard/graph-status';
import { JobBadge } from '~/components/dashboard/job-badge';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { JobPanel } from '~/components/dashboard/job-panel';
import { RunHeader } from '~/components/dashboard/run-header';
import { GraphSkeleton } from '~/components/dashboard/skeletons';
import { StatusDot } from '~/components/dashboard/status-dot';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Fixtures, Reveal, Specimen } from '~/components/playground/kit';
import { results } from '~/lib/activity';
import { displayStates, stateLabels, type GraphJob, type GraphNode } from '~/lib/graph';
import type { Answers } from '~/lib/playground/client';
import { launch, pullRequest } from '~/lib/playground/jobs';
import { iso } from '~/lib/playground/names';
import { artifacts, graphs, jobLog, jobNode, matrixJobs, matrixNode, panelJobs, recordJob, runHeaders, snapshot } from '~/lib/playground/run';

const RunGraphCanvas = lazy(() => import('~/components/dashboard/run-graph'));

const answers: Answers = [
    [['run-artifacts', 1, 901, 1, true], artifacts],
    [['run-artifacts', 1, 902, 3, true], []],
    [['run-artifacts', 1, 903, 1, false], new Error('GitHub could not list the artifacts.')],
    [['run-artifacts', 1, 905, 1, true], artifacts],
    [['job-log', 1, panelJobs.failed.id], jobLog],
    [['job-log', 1, panelJobs.collapsed.id], jobLog],
    [['job-log', 1, panelJobs.unavailable.id], new Error('GitHub has deleted this log.')],
    ...matrixJobs.map(({ id }) => [['job-log', 1, id], jobLog] as const),
    [['job-log', 1, panelJobs.long.id], jobLog],
];

function Graph({ title, nodes }: { title: string; nodes: readonly GraphNode[] }): ReactNode {
    const [selected, setSelected] = useState<string>();
    return (
        <Specimen title={title}>
            <Suspense fallback={<GraphSkeleton />}>
                <RunGraphCanvas nodes={nodes} selected={selected} onSelect={setSelected} onLogs={setSelected} />
            </Suspense>
        </Specimen>
    );
}

function Panel({ title, node, job, jobId }: { title: string; node?: GraphNode; job?: GraphJob; jobId?: number }): ReactNode {
    const [data] = useState(() => snapshot());
    const [chosen, setChosen] = useState(job);
    return (
        <Specimen title={title}>
            <Reveal label="panel">
                <JobPanel
                    node={node}
                    job={chosen}
                    jobId={jobId ?? chosen?.id}
                    repoId={1}
                    snapshot={data}
                    pullRequest={pullRequest}
                    onSelect={(id) => setChosen(node?.jobs.find((own) => own.id === id))}
                    onClose={() => {}}
                />
            </Reveal>
        </Specimen>
    );
}

export function RunSection(): ReactNode {
    const [selected, setSelected] = useState<number>();
    return (
        <Fixtures answers={answers}>
            <a href="/playground/graph" className="text-sm underline underline-offset-4">
                Open the animation playground (play the timeline, tune the edges)
            </a>
            {runHeaders.map(([title, graph]) => (
                <Specimen key={title} title={`Run header: ${title}`}>
                    <Card className="gap-0 overflow-hidden py-0">
                        <RunHeader graph={graph} repoId={1} />
                    </Card>
                </Specimen>
            ))}
            {graphs.map(([title, nodes]) => (
                <Graph key={title} title={`Graph: ${title}`} nodes={nodes} />
            ))}
            {Object.values(panelJobs).map((job) => (
                <Panel key={job.id} title={`Job panel: ${job.name.slice(0, 40)}`} node={jobNode(job)} job={job} />
            ))}
            <Panel title="Job panel: matrix of 18" node={matrixNode} job={matrixJobs[4]} />
            <Panel title="Job panel: step GitHub has not listed" node={{ ...jobNode(panelJobs.queued), name: 'deploy', jobs: [] }} />
            <Panel title="Job panel: job from an earlier attempt" jobId={recordJob.id} />
            <Specimen title="Job list">
                <GraphJobs jobs={Object.values(panelJobs)} selected={selected} onSelect={setSelected} />
            </Specimen>
            <Specimen title="Job details dialog (long names, runner lost)">
                <JobDialog
                    job={recordJob}
                    pullRequest={pullRequest}
                    launch={launch(recordJob, { stopReason: 'lost' })}
                    snapshotAt={iso()}
                    trigger={<Button variant="outline">Open job details</Button>}
                />
            </Specimen>
            <Specimen title="State glyphs and outcome badges">
                <ul className="flex flex-wrap gap-4 text-sm">
                    {displayStates.map((state) => (
                        <li key={state} className="flex items-center gap-1.5">
                            <StateGlyph state={state} />
                            {stateLabels[state]}
                        </li>
                    ))}
                    <li className="flex items-center gap-1.5">
                        <StatusDot className="bg-success" ping />
                        Status dot
                    </li>
                </ul>
                <div className="flex flex-wrap gap-2">
                    {[...results, 'Running' as const, 'Queued' as const, 'Failed' as const].map((result) => (
                        <JobBadge key={result} result={result} />
                    ))}
                    {results.map((result) => (
                        <JobBadge key={result} result={result} compact />
                    ))}
                </div>
            </Specimen>
        </Fixtures>
    );
}
