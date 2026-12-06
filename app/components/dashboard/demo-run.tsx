import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { External } from '~/components/dashboard/external';
import { failingChecks, PermissionFix, PermissionProblem } from '~/components/dashboard/permission-fix';
import { Button } from '~/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Skeleton } from '~/components/ui/skeleton';
import { demoWorkflowPath, type DemoRepository, type DemoRun } from '~/lib/demo';
import type { AppAccess } from '~/lib/github-app';
import { demoRepositoriesQuery, runDemo } from '~/lib/demo-actions';
import { liveKeys } from '~/lib/live/keys';
import { snapshotQuery } from '~/lib/snapshot';

function Started({ run }: { run: Extract<DemoRun, { state: 'started' }> }): ReactNode {
    const navigate = useNavigate();
    const { data: listed } = useQuery({
        ...snapshotQuery(),
        select: ({ jobs }) => jobs.some((job) => job.repoId === run.repoId && job.runId === run.runId),
    });
    useEffect(() => {
        if (listed) void navigate({ to: '/runs/$repoId/$runId', params: { repoId: run.repoId, runId: run.runId } });
    }, [listed, navigate, run]);
    return (
        <div role="status" className="text-sm">
            <p>Demo started. This page opens the run as soon as GitHub reports its first job.</p>
            <External href={run.url}>Watch it on GitHub</External>
        </div>
    );
}

function Problem({ children }: { children: ReactNode }): ReactNode {
    return (
        <div role="alert" className="text-destructive text-sm wrap-anywhere">
            {children}
        </div>
    );
}

export function Missing({ repository }: { repository?: string }): ReactNode {
    return (
        <Problem>
            <code className="font-mono">{demoWorkflowPath}</code> is not on the default branch of{' '}
            {repository ? <strong>{repository}</strong> : 'any repository the app can reach'}. Add it from the source repository to the default branch
            of your copy (or sync your fork){repository ? '' : ', and give the app access to that repository'}, then try again.
        </Problem>
    );
}

export function Refused({ access }: { access: AppAccess }): ReactNode {
    return failingChecks(access, ['actions']).length ? (
        <>
            <Problem>GitHub refused to start the workflow: the app does not have the Actions permission it needs.</Problem>
            <PermissionFix access={access} only={['actions']} />
        </>
    ) : (
        <Problem>
            GitHub refused to start the workflow, although the app has the Actions permission. GitHub can take a minute to apply a permission that was
            just accepted. Try again.
        </Problem>
    );
}

function Dispatch({ repositories }: { repositories: readonly DemoRepository[] }): ReactNode {
    const [repoId, setRepoId] = useState(repositories[0].repoId);
    const submit = useServerFn(runDemo);
    const queryClient = useQueryClient();
    const run = useMutation({
        mutationFn: () => submit({ data: { repoId } }),
        onSuccess: (result) => {
            if (result.state === 'forbidden') queryClient.setQueryData(liveKeys.appAccess, result.access);
        },
    });
    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                {repositories.length > 1 && (
                    <Select value={`${repoId}`} onValueChange={(value) => setRepoId(Number(value))}>
                        <SelectTrigger aria-label="Repository for the demo" className="bg-card max-w-full data-[size=default]:h-11">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {repositories.map(({ repoId, repository }) => (
                                <SelectItem key={repoId} value={`${repoId}`}>
                                    {repository}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
                <Button variant="brand" className="h-11" disabled={run.isPending || run.data?.state === 'started'} onClick={() => run.mutate()}>
                    {run.isPending ? 'Starting…' : 'Run the demo'}
                </Button>
            </div>
            {repositories.length === 1 && <p className="text-muted-foreground text-xs wrap-anywhere">Runs in {repositories[0].repository}.</p>}
            {run.error && <Problem>{run.error.message}</Problem>}
            {run.data?.state === 'missing' && <Missing repository={repositories.find((own) => own.repoId === repoId)?.repository} />}
            {run.data?.state === 'forbidden' && <Refused access={run.data.access} />}
            {run.data?.state === 'started' && <Started run={run.data} />}
        </>
    );
}

export function DemoRunner(): ReactNode {
    const { data, error } = useQuery(demoRepositoriesQuery());
    return (
        <section className="space-y-2 rounded-lg border p-3">
            <h3 className="text-sm font-semibold">Demo run</h3>
            <p className="text-muted-foreground text-sm">Two short jobs on a basic runner. Nothing to copy or commit.</p>
            {error ? (
                <>
                    <Problem>{error.message}</Problem>
                    <PermissionProblem only={['contents']} />
                </>
            ) : !data ? (
                <Skeleton className="h-11 w-36" />
            ) : data.length === 0 ? (
                <Missing />
            ) : (
                <Dispatch repositories={data} />
            )}
        </section>
    );
}
