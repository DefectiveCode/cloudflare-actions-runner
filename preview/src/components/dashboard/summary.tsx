import type { ReactNode } from 'react';
import { EstimatedCost } from '~/components/dashboard/estimated-cost';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { duration, median, quantity, runtime, started, wait } from '~/lib/jobs';
import type { Job } from '../../../proof';

export function Summary({ records, snapshotAt }: { records: readonly Job[]; snapshotAt: string }): ReactNode {
    const attempts = records.filter(started);
    const sample = quantity(attempts.length, 'started attempt');
    const typical = (values: number[]) => (values.length ? duration(median(values)) : '—');
    const metrics = [
        ['Job attempts', records.length],
        ['Succeeded', records.filter((job) => job.conclusion === 'success').length],
        ['Canceled / failed', records.filter((job) => job.conclusion === 'cancelled' || job.conclusion === 'failure').length],
        ['Estimated cost', <EstimatedCost key="cost" className="-ms-3 text-3xl" />],
        ['Median queue to start', typical(attempts.map((job) => wait(job, snapshotAt))), sample],
        ['Median execution', typical(attempts.map((job) => runtime(job, snapshotAt)!)), sample],
    ] as const;
    return (
        <section aria-label="Activity summary" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {metrics.map(([label, value, note]) => (
                <Card key={label} className="gap-2 py-4">
                    <CardHeader className="px-4 lg:px-5">
                        <CardTitle className="text-muted-foreground text-sm font-medium">{label}</CardTitle>
                    </CardHeader>
                    <CardContent className="flex min-h-10 items-center px-4 text-3xl font-semibold tracking-tight tabular-nums lg:px-5">
                        {value}
                    </CardContent>
                    {note && <p className="text-muted-foreground px-4 text-xs lg:px-5">{note}</p>}
                </Card>
            ))}
        </section>
    );
}
