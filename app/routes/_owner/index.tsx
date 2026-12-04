import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Segmented } from '~/components/app/segmented';
import { Shell } from '~/components/app/shell';
import { DailyChart } from '~/components/dashboard/daily-chart';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { History } from '~/components/dashboard/history';
import { LiveBoard } from '~/components/dashboard/live-board';
import { RunnerProblems } from '~/components/dashboard/runner-problems';
import { DashboardSkeleton } from '~/components/dashboard/skeletons';
import { Summary } from '~/components/dashboard/summary';
import {
    defaultBoardQuery,
    defaultPeriod,
    historyPeriod,
    periodLabel,
    periodRecords,
    periods,
    type BoardQuery,
    type Period,
    type Snapshot,
} from '~/lib/activity';
import { filterLabel, filterSchema, type Filter, type HistoryQuery } from '~/lib/search';
import { boardQuery, historyQuery, snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/')({
    validateSearch: filterSchema,
    loaderDeps: ({ search }) => ({
        days: filterLabel(search) ? historyPeriod : defaultPeriod,
        board: boardSearch(search),
        history: historySearch(search, defaultPeriod),
    }),
    loader: async ({ context, deps }) => {
        await Promise.all([
            context.queryClient.ensureQueryData(historyQuery(deps.history)),
            context.queryClient.ensureQueryData(snapshotQuery(deps.days)),
            context.queryClient.ensureQueryData(boardQuery(deps.board)),
        ]);
    },
    component: Home,
    pendingComponent: () => (
        <Shell>
            <DashboardSkeleton />
        </Shell>
    ),
});

type PeriodOption = `${Period}`;

const historySearch = ({ repo, branch, pr, view, outcome }: Filter, days: Period): HistoryQuery => ({
    days: filterLabel({ repo, branch, pr }) ? historyPeriod : days,
    view: view ?? 'pulls',
    outcome,
    repo,
    branch,
    pr,
});

const boardSearch = ({ show, group, page }: Filter): BoardQuery => ({
    show: show ?? defaultBoardQuery.show,
    group: group ?? defaultBoardQuery.group,
    page: page ?? defaultBoardQuery.page,
});

function Home(): ReactNode {
    const [period, setPeriod] = useState<PeriodOption>(`${defaultPeriod}`);
    const label = filterLabel(Route.useSearch());
    const filtered = label !== null;
    const [shownLabel, setShownLabel] = useState<string | null>(null);
    if (label !== shownLabel) {
        setShownLabel(label);
        if (label) setPeriod(`${historyPeriod}`);
    }
    const days = useDeferredValue(Number(period) as Period);
    const { data } = useSuspenseQuery(snapshotQuery(useDeferredValue(filtered) ? historyPeriod : days));
    return <Dashboard data={data} days={days} period={period} onPeriodChange={setPeriod} />;
}

type DashboardProps = { data: Snapshot; days: Period; period: PeriodOption; onPeriodChange: (period: PeriodOption) => void };

function Dashboard({ data, days, period, onPeriodChange }: DashboardProps): ReactNode {
    const { snapshotAt, installation, health, jobs } = data;
    const filter = Route.useSearch();
    const navigate = Route.useNavigate();
    const label = filterLabel(filter);
    const records = useMemo(() => periodRecords(data, days), [data, days]);
    const shownBoard = boardSearch(filter);
    const { data: board } = useQuery(boardQuery(shownBoard));
    const { data: history } = useQuery(historyQuery(historySearch(filter, days)));
    return (
        <Shell>
            <div className="pb-1">
                <h1 className="page-title">Runner overview</h1>
                <p className="text-muted-foreground mt-2 text-sm">Self-hosted runners for {installation.organization || 'your repositories'}.</p>
            </div>
            <HealthStrip health={health} installation={installation} snapshotAt={snapshotAt} />
            {board && (
                <LiveBoard
                    board={board}
                    snapshotAt={snapshotAt}
                    limits={data.limits}
                    query={shownBoard}
                    onQuery={({ show, group, page }) =>
                        navigate({
                            search: (current) => ({
                                ...current,
                                show: show === 'all' ? undefined : show,
                                group: group === 'pr' ? undefined : group,
                                page: page === 1 ? undefined : page,
                            }),
                            replace: true,
                            resetScroll: false,
                        })
                    }
                />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <h2 className="section-title">Activity</h2>
                <Segmented
                    label="Date range"
                    value={period}
                    options={periods.map((option) => [`${option}`, periodLabel(option)] as const)}
                    onChange={onPeriodChange}
                />
            </div>
            <Summary records={records} snapshotAt={snapshotAt} />
            <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1.6fr_1fr]">
                <DailyChart series={data.series[days]!} days={days} />
                <RunnerProblems records={records} jobs={jobs} snapshotAt={snapshotAt} />
            </div>
            <History
                view={filter.view ?? 'pulls'}
                onViewChange={(view) => navigate({ search: ({ outcome, ...current }) => ({ ...current, view }), replace: true, resetScroll: false })}
                outcome={filter.outcome}
                onOutcome={(outcome) => navigate({ search: (current) => ({ ...current, outcome }), replace: true, resetScroll: false })}
                rows={history}
                filter={label}
                onClearFilter={() => navigate({ search: ({ repo, branch, pr, ...kept }) => kept, resetScroll: false })}
            />
        </Shell>
    );
}
