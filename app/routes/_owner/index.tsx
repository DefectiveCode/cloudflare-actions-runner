import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Segmented } from '~/components/app/segmented';
import { Shell } from '~/components/app/shell';
import { DailyChart } from '~/components/dashboard/daily-chart';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { History } from '~/components/dashboard/history';
import { JobSearch } from '~/components/dashboard/job-search';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { LiveBoard } from '~/components/dashboard/live-board';
import { RunnerProblems } from '~/components/dashboard/runner-problems';
import { Summary } from '~/components/dashboard/summary';
import { defaultPeriod, historyPeriod, periodLabel, periodRecords, periods, type Period, type Snapshot } from '~/lib/activity';
import { utc } from '~/lib/jobs';
import { filterChanges, filterLabel, filterRecords, filterSchema } from '~/lib/search';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/')({
    validateSearch: filterSchema,
    loaderDeps: ({ search }) => ({ days: filterLabel(search) ? historyPeriod : defaultPeriod }),
    loader: async ({ context, deps }) => {
        await context.queryClient.ensureQueryData(snapshotQuery(deps.days));
    },
    component: Home,
});

type PeriodOption = `${Period}`;

function Home(): ReactNode {
    const [period, setPeriod] = useState<PeriodOption>(`${defaultPeriod}`);
    const filtered = filterLabel(Route.useSearch()) !== null;
    const days = useDeferredValue(Number(period) as Period);
    const { data } = useSuspenseQuery(snapshotQuery(useDeferredValue(filtered) ? historyPeriod : days));
    return <Dashboard data={data} days={days} period={period} onPeriodChange={setPeriod} />;
}

type DashboardProps = { data: Snapshot; days: Period; period: PeriodOption; onPeriodChange: (period: PeriodOption) => void };

function Dashboard({ data, days, period, onPeriodChange }: DashboardProps): ReactNode {
    const { snapshotAt, installation, health, jobs, runs } = data;
    const filter = Route.useSearch();
    const navigate = Route.useNavigate();
    const label = filterLabel(filter);
    const records = useMemo(() => periodRecords(data, days), [data, days]);
    const history = useMemo(() => (label ? filterRecords(data, filter) : records), [data, filter, label, records]);
    return (
        <Shell
            actions={
                <>
                    <JobSearch snapshotAt={snapshotAt} onFilter={() => onPeriodChange(`${historyPeriod}`)} />
                    <LimitsDialog limits={data.limits} />
                </>
            }
        >
            <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 pb-1">
                <div>
                    <h1 className="text-4xl font-semibold tracking-tight">Runner overview</h1>
                    <p className="text-muted-foreground mt-2 text-sm">Self-hosted runners for {installation.organization || 'your repositories'}.</p>
                </div>
                <time dateTime={snapshotAt} className="text-muted-foreground text-xs">
                    As of {utc(snapshotAt)}
                </time>
            </div>
            <HealthStrip health={health} installation={installation} snapshotAt={snapshotAt} />
            <LiveBoard snapshot={data} />
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <h2 className="text-2xl font-semibold tracking-tight">Activity</h2>
                <Segmented
                    label="UTC date range"
                    value={period}
                    options={periods.map((option) => [`${option}`, periodLabel(option)] as const)}
                    onChange={onPeriodChange}
                />
            </div>
            <Summary records={records} snapshotAt={snapshotAt} />
            <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1.6fr_1fr]">
                <DailyChart records={records} snapshotAt={snapshotAt} days={days} />
                <RunnerProblems records={records} jobs={jobs} snapshotAt={snapshotAt} />
            </div>
            <History
                view={filter.view ?? 'pulls'}
                onViewChange={(view) => navigate({ search: (current) => ({ ...current, view }), replace: true, resetScroll: false })}
                changes={filterChanges(data.changes, filter)}
                records={history}
                runs={runs}
                snapshotAt={snapshotAt}
                filter={label}
                onClearFilter={() => navigate({ search: ({ view }) => ({ view }), resetScroll: false })}
            />
        </Shell>
    );
}
