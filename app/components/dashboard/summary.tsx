import type { ReactNode } from 'react';
import { Help } from '~/components/dashboard/job-field';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { costHelp, summarize, type Records } from '~/lib/activity';
import { cn } from '~/lib/utils';
import { formatCount, money } from '~/lib/format';

export function Summary({ records, snapshotAt }: { records: Records; snapshotAt: string }): ReactNode {
    const totals = summarize(records, snapshotAt);
    const metrics = [
        [
            'Jobs run',
            formatCount(totals.run),
            `${formatCount(totals.canceled)} canceled`,
            'Finished jobs in this period, including any canceled before a runner picked them up.',
        ],
        ['Succeeded', formatCount(totals.succeeded), null, 'Jobs GitHub recorded as successful.'],
        ['Job failures', formatCount(totals.failed), null, 'Jobs where a step failed or timed out while the runner kept working.'],
        [
            'Runner problems',
            formatCount(totals.problems),
            null,
            'Runners that failed to start, were never claimed, were stopped at the lifetime limit or for a job that did not match, or were lost mid-job. The runner caused these.',
        ],
        ['Estimated cost', money(totals.cost), 'Includes live runners so far', costHelp],
    ] as const;
    return (
        <section aria-label="Activity summary" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {metrics.map(([label, value, note, help], index) => (
                <Card key={label} className={cn('justify-between gap-2 py-4', index === metrics.length - 1 && 'col-span-2 lg:col-span-1')}>
                    <CardHeader className="px-4 max-sm:px-3">
                        <CardTitle className="text-muted-foreground flex items-center gap-1 text-[13px] font-medium sm:text-sm">
                            {label}
                            <Help field={label}>{help}</Help>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 max-sm:px-3">
                        <p data-metric={label} className="text-3xl font-semibold tracking-tight tabular-nums">
                            {value}
                        </p>
                        {note && <p className="text-muted-foreground mt-1 text-xs">{note}</p>}
                    </CardContent>
                </Card>
            ))}
        </section>
    );
}
