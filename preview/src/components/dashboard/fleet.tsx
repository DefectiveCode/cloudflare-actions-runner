import type { ReactNode } from 'react';
import { JobBadge } from '~/components/dashboard/job-badge';
import { JobDialog } from '~/components/dashboard/job-dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { quantity } from '~/lib/jobs';
import type { Job } from '../../../proof';

export function Fleet({ jobs, snapshotAt, concurrent }: { jobs: readonly Job[]; snapshotAt: string; concurrent: number }): ReactNode {
    const active = jobs.filter((job) => job.status !== 'completed');
    const running = active.filter((job) => job.status === 'in_progress').length;
    return (
        <Card role="region" aria-labelledby="fleet-title" className="min-w-0 gap-4 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 sm:px-5">
                <div>
                    <p className="eyebrow">Capacity</p>
                    <CardTitle className="mt-2 text-xl">
                        <h2 id="fleet-title">Runner activity</h2>
                    </CardTitle>
                </div>
                <Badge variant="outline" className="text-muted-foreground font-mono">
                    {running} running · {active.length - running} queued
                </Badge>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 px-4 sm:px-5">
                {active.length ? (
                    <ul className="divide-y">
                        {active.map((job) => (
                            <li key={job.id}>
                                <JobDialog
                                    job={job}
                                    snapshotAt={snapshotAt}
                                    trigger={
                                        <Button variant="ghost" className="min-h-12 w-full justify-between px-2">
                                            {job.name} · Attempt {job.attempt}
                                            <JobBadge job={job} />
                                        </Button>
                                    }
                                />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className="flex flex-1 items-center gap-3 rounded-lg border border-dashed px-4 py-5">
                        <div className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-lg">
                            <Icon name="server" size={18} />
                        </div>
                        <div>
                            <p className="text-sm font-semibold">No active or queued jobs</p>
                            <p className="text-muted-foreground mt-1 text-xs">Completed attempts appear in recent jobs.</p>
                        </div>
                    </div>
                )}
                <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>Local concurrency limit</span>
                    <strong className="text-foreground font-mono font-medium">{quantity(concurrent, 'runner')}</strong>
                </div>
            </CardContent>
        </Card>
    );
}
