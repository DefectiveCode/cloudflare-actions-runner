import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EstimateBar } from '~/components/dashboard/estimate-bar';
import { External } from '~/components/dashboard/external';
import { GraphStatus, StateGlyph, stateLabel } from '~/components/dashboard/graph-status';
import { jobsOf } from '~/components/dashboard/run-header';
import { Button } from '~/components/ui/button';
import type { DemoRun } from '~/lib/demo';
import { progressOf } from '~/lib/estimate';
import { duration } from '~/lib/format';
import { displayState, runState, stateLabels } from '~/lib/graph';
import { secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { runGraphQuery } from '~/lib/run-graph';

type Started = Extract<DemoRun, { state: 'started' }>;

export function DemoProgress({ run, onAgain }: { run: Started; onAgain: () => void }): ReactNode {
    const { data: graph, error } = useQuery(runGraphQuery(run.repoId, run.runId));
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(opened);
    const jobs = graph ? jobsOf(graph) : [];
    const state = graph && displayState(runState(graph.run, jobs));
    const finished = graph?.run.status === 'completed';
    return (
        <div className="space-y-3 text-sm">
            <p role="status" className="flex items-center gap-2 font-medium">
                {state ? <StateGlyph state={state} /> : <StateGlyph state="queued" />}
                {state ? `Demo ${stateLabels[state].toLowerCase()}` : 'Demo started. Waiting for GitHub to report its first job…'}
            </p>
            {error && !graph && <p className="text-muted-foreground text-xs">{error.message}</p>}
            {jobs.length > 0 && (
                <ul aria-label="Demo jobs" className="divide-y rounded-lg border">
                    {jobs.map((job) => {
                        const elapsed = job.startedAt ? secondsBetween(job.startedAt, job.completedAt ?? now) : null;
                        const progress =
                            job.status === 'in_progress' && job.estimate && elapsed !== null ? progressOf(elapsed, job.estimate) : undefined;
                        return (
                            <li key={job.id} className="space-y-1.5 px-3 py-2.5">
                                <p className="flex items-center gap-2">
                                    <GraphStatus status={job.status} conclusion={job.conclusion} />
                                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{job.name}</span>
                                    <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                                        {stateLabel(job)}
                                        {elapsed !== null && ` · ${duration(Math.max(0, elapsed))}`}
                                    </span>
                                </p>
                                {progress && <EstimateBar progress={progress} className="h-1" />}
                            </li>
                        );
                    })}
                </ul>
            )}
            {finished && (
                <p role="status" className={state === 'succeeded' ? 'text-success' : 'text-destructive'}>
                    {state === 'succeeded'
                        ? 'The demo succeeded, so runners work end to end.'
                        : 'The demo did not succeed. Open the run to see which job failed and why.'}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-x-5">
                <External href={`/runs/${run.repoId}/${run.runId}`}>Open run</External>
                <External href={run.url}>View on GitHub</External>
                {finished && (
                    <Button variant="outline" className="min-h-11" onClick={onAgain}>
                        Run it again
                    </Button>
                )}
            </div>
        </div>
    );
}
