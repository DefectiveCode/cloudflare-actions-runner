import { useState, type ReactNode } from 'react';
import { DailyChart } from '~/components/dashboard/daily-chart';
import { History } from '~/components/dashboard/history';
import { RunnerOutputView } from '~/components/dashboard/runner-output';
import { RunnerProblems } from '~/components/dashboard/runner-problems';
import { Summary } from '~/components/dashboard/summary';
import { Card, CardContent } from '~/components/ui/card';
import { Fixtures, Specimen } from '~/components/playground/kit';
import type { Records } from '~/lib/activity';
import { history, series, timeZone } from '~/lib/playground/activity';
import { problemRecords, typicalRecords } from '~/lib/playground/jobs';
import { iso } from '~/lib/playground/names';
import { runnerOutputs } from '~/lib/playground/settings';
import type { Answers } from '~/lib/playground/client';
import type { HistoryRows, HistoryView } from '~/lib/search';

export function SummarySection(): ReactNode {
    const [sets] = useState((): readonly (readonly [string, Records])[] => [
        ['Typical', typicalRecords(23)],
        ['Zero', { jobs: [], launches: [] }],
        ['Huge numbers', typicalRecords(12_000, 28_000)],
    ]);
    return sets.map(([title, records]) => (
        <Specimen key={title} title={title}>
            <Summary records={records} snapshotAt={iso()} />
        </Specimen>
    ));
}

const charts = [
    ['Seven days', series.week, 7],
    ['Thirty days', series.month, 30],
    ['Today, hour by hour', series.hours, 1],
    ['Empty', series.empty, 7],
    ['A single day', series.single, 7],
    ['One enormous spike', series.spike, 30],
    ['Cost under a cent', series.tiny, 7],
] as const;

export function ChartSection(): ReactNode {
    return (
        <div className="grid gap-5 lg:grid-cols-2">
            {charts.map(([title, buckets, days]) => (
                <Specimen key={title} title={title}>
                    <DailyChart series={buckets} days={days} timeZone={timeZone} />
                </Specimen>
            ))}
        </div>
    );
}

const outputs: Answers = [
    [['runner-output', 'cf-runner-with-output'], runnerOutputs.typical],
    [['runner-output', 'cf-runner-no-output'], runnerOutputs.empty],
    [['runner-output', 'cf-runner-updating'], new Error('The RPC receiver does not implement the method "runnerOutput".')],
    [['runner-output', 'cf-runner-unavailable'], new Error('Runner output could not be read.')],
];

export function ProblemsSection(): ReactNode {
    const [sets] = useState(() => {
        const many = Array.from({ length: 12 }, () => problemRecords());
        return [
            ['Each outcome', problemRecords()],
            ['None', { jobs: [], launches: [] }],
            ['Very long names', problemRecords(true)],
            ['Sixty problems', { jobs: many.flatMap(({ jobs }) => jobs), launches: many.flatMap(({ launches }) => launches) }],
        ] as const;
    });
    return (
        <Fixtures answers={outputs}>
            <p className="text-muted-foreground text-xs">
                Open the rows for each dialog state: failed to start has output, never claimed has none, hit time limit says Updating…, runner lost
                stays loading and the mismatched runner errors.
            </p>
            <div className="grid gap-5 lg:grid-cols-2">
                {sets.map(([title, records]) => (
                    <Specimen key={title} title={title}>
                        <RunnerProblems records={records} jobs={records.jobs} snapshotAt={iso()} />
                    </Specimen>
                ))}
            </div>
            <div className="grid gap-5 lg:grid-cols-3">
                {Object.entries(runnerOutputs).map(([title, output]) => (
                    <Specimen key={title} title={`Runner output: ${title}`}>
                        <Card className="py-4">
                            <CardContent className="px-4">
                                <RunnerOutputView {...output} />
                            </CardContent>
                        </Card>
                    </Specimen>
                ))}
            </div>
        </Fixtures>
    );
}

function HistoryDemo({
    title,
    rows,
    error,
    view: opening = 'pulls',
    filtered,
}: {
    title: string;
    rows?: HistoryRows;
    error?: Error;
    view?: HistoryView;
    filtered?: string;
}): ReactNode {
    const [view, setView] = useState<HistoryView>(opening);
    const [outcome, setOutcome] = useState(filtered);
    return (
        <Specimen title={title}>
            <History
                days={7}
                view={view}
                onViewChange={(next) => {
                    setView(next);
                    setOutcome(undefined);
                }}
                outcome={outcome}
                onOutcome={setOutcome}
                rows={rows}
                error={error}
                onRetry={() => {}}
            />
        </Specimen>
    );
}

export function HistorySection(): ReactNode {
    return (
        <>
            <HistoryDemo title="Pull requests" rows={history.typical} />
            <HistoryDemo title="Jobs" rows={history.typical} view="jobs" />
            <HistoryDemo title="Many rows (paged)" rows={history.many} />
            <HistoryDemo title="Long names" rows={history.long} />
            <HistoryDemo title="Long names, jobs view" rows={history.long} view="jobs" />
            <HistoryDemo title="Empty" rows={history.empty} />
            <HistoryDemo title="Empty, jobs view" rows={history.empty} view="jobs" />
            <HistoryDemo title="Empty because of the outcome filter" rows={history.empty} filtered="Failed" />
            <HistoryDemo title="Loading" />
            <HistoryDemo title="Error" error={new Error('History is unavailable.')} />
        </>
    );
}
