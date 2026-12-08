import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { Segmented } from '~/components/app/segmented';
import { Shell } from '~/components/app/shell';
import { DailyChart } from '~/components/dashboard/daily-chart';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { History } from '~/components/dashboard/history';
import { LiveBoard } from '~/components/dashboard/live-board';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { RunnerProblems } from '~/components/dashboard/runner-problems';
import { DashboardSkeleton } from '~/components/dashboard/skeletons';
import { SpendingBanner } from '~/components/dashboard/spending-banner';
import { Summary } from '~/components/dashboard/summary';
import { UpdateBanner } from '~/components/dashboard/update-banner';
import { defaultBoardQuery, defaultPeriod, periodLabel, periodRecords, periods, type BoardQuery, type Period, type Snapshot } from '~/lib/activity';
import { useIsAdmin } from '~/lib/member';
import { filterSchema, type Filter, type HistoryQuery } from '~/lib/search';
import { boardQuery, historyQuery, snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/')({
    validateSearch: filterSchema,
    loaderDeps: ({ search }) => ({ board: boardSearch(search), history: historySearch(search, defaultPeriod) }),
    loader: async ({ context, deps }) => {
        void context.queryClient.prefetchQuery(historyQuery(deps.history));
        await Promise.all([context.queryClient.ensureQueryData(snapshotQuery()), context.queryClient.ensureQueryData(boardQuery(deps.board))]);
    },
    component: Home,
    pendingComponent: () => (
        <Shell>
            <DashboardSkeleton />
        </Shell>
    ),
});

type PeriodOption = `${Period}`;

const historySearch = ({ view, outcome }: Filter, days: Period): HistoryQuery => ({ days, view: view ?? 'pulls', outcome });

const boardSearch = ({ show, group, page }: Filter): BoardQuery => ({
    show: show ?? defaultBoardQuery.show,
    group: group ?? defaultBoardQuery.group,
    page: page ?? defaultBoardQuery.page,
});

function Home(): ReactNode {
    const [period, setPeriod] = useState<PeriodOption>(`${defaultPeriod}`);
    const days = useDeferredValue(Number(period) as Period);
    const { data } = useSuspenseQuery(snapshotQuery(days));
    return <Dashboard data={data} days={days} period={period} onPeriodChange={setPeriod} />;
}

type DashboardProps = { data: Snapshot; days: Period; period: PeriodOption; onPeriodChange: (period: PeriodOption) => void };

function Dashboard({ data, days, period, onPeriodChange }: DashboardProps): ReactNode {
    const { snapshotAt, installation, health, jobs } = data;
    const admin = useIsAdmin();
    const filter = Route.useSearch();
    const navigate = Route.useNavigate();
    const records = useMemo(() => periodRecords(data, days), [data, days]);
    const shownBoard = boardSearch(filter);
    const { data: board } = useQuery(boardQuery(shownBoard));
    const history = useQuery(historyQuery(historySearch(filter, days)));
    return (
        <Shell>
            <PageSection
                heading={
                    <div>
                        <h1 className="page-title">Runner overview</h1>
                        <p className="text-muted-foreground mt-2 text-sm">
                            Self-hosted runners for {installation.organization || 'your repositories'}.
                        </p>
                    </div>
                }
            >
                <SpendingBanner spending={data.spending} />
                {admin && installation.update && <UpdateBanner {...installation.update} />}
                {admin && <PermissionProblem card />}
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
            </PageSection>
            <PageSection
                className="pt-2 sm:pt-3"
                heading={
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="section-title">Activity</h2>
                        <Segmented
                            label="Date range"
                            value={period}
                            options={periods.map((option) => [`${option}`, periodLabel(option)] as const)}
                            onChange={onPeriodChange}
                        />
                    </div>
                }
            >
                <Summary records={records} snapshotAt={snapshotAt} />
                <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1.6fr_1fr]">
                    <DailyChart series={data.series[days]!} days={days} timeZone={data.timeZone} />
                    <RunnerProblems records={records} jobs={jobs} snapshotAt={snapshotAt} />
                </div>
                <History
                    days={days}
                    view={filter.view ?? 'pulls'}
                    onViewChange={(view) =>
                        navigate({ search: ({ outcome, ...current }) => ({ ...current, view }), replace: true, resetScroll: false })
                    }
                    outcome={filter.outcome}
                    onOutcome={(outcome) => navigate({ search: (current) => ({ ...current, outcome }), replace: true, resetScroll: false })}
                    rows={history.data}
                    error={history.error}
                    retrying={history.isFetching}
                    onRetry={() => void history.refetch()}
                />
            </PageSection>
        </Shell>
    );
}
