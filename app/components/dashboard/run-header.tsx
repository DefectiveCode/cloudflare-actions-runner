import type { ReactNode } from 'react';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { Artifacts } from '~/components/dashboard/artifacts';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Icon, type IconName } from '~/components/ui/icon';
import { displayState, runState, type DisplayState, type GraphJob, type RunGraph } from '~/lib/graph';
import { cn } from '~/lib/utils';

export const jobsOf = ({ nodes, unplaced }: RunGraph): GraphJob[] => [...nodes.flatMap(({ jobs }) => jobs), ...unplaced];

const tones: Partial<Record<DisplayState, string>> = {
    running: 'bg-success-surface text-success',
    succeeded: 'bg-success-surface text-success',
    failed: 'bg-danger-surface text-destructive',
    starting: 'bg-warning-surface text-warning',
};

function Fact({ icon, children }: { icon: IconName; children: ReactNode }): ReactNode {
    return (
        <li className="flex min-w-0 items-center gap-1.5">
            <Icon name={icon} size={12} className="shrink-0" />
            {children}
        </li>
    );
}

export function RunHeader({ graph, repoId }: { graph: RunGraph; repoId: number }): ReactNode {
    const { repository, run, pullRequest } = graph;
    const state = runState(run, jobsOf(graph));
    return (
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4 sm:p-5">
            <div className="min-w-0 flex-1 basis-80 space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <h1 className="min-w-0 text-2xl leading-tight font-semibold tracking-tight wrap-anywhere">{run.title || run.workflow}</h1>
                    <Badge variant="secondary" className={cn('gap-1.5 px-2.5 py-1', tones[displayState(state)])}>
                        <GraphStatus {...state} />
                        {stateLabel(state)}
                    </Badge>
                </div>
                <ul aria-label="Run details" className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
                    <Fact icon="circle-play">
                        {run.workflow}
                        {run.attempt > 1 && ` · attempt ${run.attempt}`}
                    </Fact>
                    <Fact icon="github">
                        <RepositoryLink repository={repository} />
                    </Fact>
                    <Fact icon="code-branch">
                        <BranchLink repository={repository} branch={run.branch} />
                    </Fact>
                    <li className="flex items-center">
                        <CommitLink repository={repository} sha={run.sha} />
                    </li>
                    {pullRequest && (
                        <li className="flex min-w-0 items-center gap-1.5">
                            <Icon name="code-pull-request" size={12} className="shrink-0" />
                            <span className="shrink-0">
                                <PullRequestLink repository={repository} number={pullRequest.number} />
                            </span>
                            {pullRequest.title && pullRequest.title !== run.title && (
                                <span className="truncate" title={pullRequest.title}>
                                    {pullRequest.title}
                                </span>
                            )}
                        </li>
                    )}
                </ul>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Artifacts repoId={repoId} runId={run.id} attempt={run.attempt} completed={run.status === 'completed'} />
                <Button asChild variant="outline" size="sm">
                    <a href={run.htmlUrl} target="_blank" rel="noopener noreferrer">
                        View run on GitHub
                        <Icon name="arrow-up-right-from-square" size={11} />
                    </a>
                </Button>
            </div>
        </header>
    );
}
