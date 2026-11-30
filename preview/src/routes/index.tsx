import { useMemo, useState, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Segmented } from '~/components/app/segmented';
import { Shell } from '~/components/app/shell';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { DailyChart } from '~/components/dashboard/daily-chart';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { History } from '~/components/dashboard/history';
import { JobSearch } from '~/components/dashboard/job-search';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { LiveRunners } from '~/components/dashboard/live-runners';
import { RunnerProblems } from '~/components/dashboard/runner-problems';
import { Summary } from '~/components/dashboard/summary';
import { periodRecords, type Snapshot } from '~/lib/activity';
import { utc } from '~/lib/jobs';
import { useLimits } from '~/lib/limits';
import { filterLabel, filterRecords, filterSchema } from '~/lib/search';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/')({
    validateSearch: filterSchema,
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: Home,
});

function Home(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    return data.onboarding.claimed ? <Dashboard data={data} /> : <ClaimInstallation onboarding={data.onboarding} />;
}

function Dashboard({ data }: { data: Snapshot }): ReactNode {
    const { snapshotAt, installation, health, jobs, runs } = data;
    const filter = Route.useSearch();
    const navigate = Route.useNavigate();
    const label = filterLabel(filter);
    const limits = useLimits(data.limits);
    const [period, setPeriod] = useState<'1' | '7' | '30'>('7');
    const days = Number(period);
    const records = useMemo(() => periodRecords(data, days), [data, days]);
    const history = useMemo(() => (label ? filterRecords(data, filter) : records), [data, filter, label, records]);
    return (
        <Shell
            actions={
                <>
                    <JobSearch snapshot={data} />
                    <LimitsDialog limits={limits} />
                </>
            }
        >
            <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 pb-1">
                <div>
                    <h1 className="text-4xl font-semibold tracking-tight">Runner overview</h1>
                    <p className="text-muted-foreground mt-2 text-sm">Self-hosted runners for {installation.organization}.</p>
                </div>
                <time dateTime={snapshotAt} className="text-muted-foreground text-xs">
                    As of {utc(snapshotAt)}
                </time>
            </div>
            <HealthStrip health={health} installation={installation} snapshotAt={snapshotAt} />
            <LiveRunners snapshot={data} concurrent={limits.concurrent} />
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <h2 className="text-2xl font-semibold tracking-tight">Activity</h2>
                <Segmented
                    label="UTC date range"
                    value={period}
                    options={[
                        ['1', 'Today'],
                        ['7', '7 days'],
                        ['30', '30 days'],
                    ]}
                    onChange={setPeriod}
                />
            </div>
            <Summary records={records} snapshotAt={snapshotAt} />
            <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1.6fr_1fr]">
                <DailyChart records={records} snapshotAt={snapshotAt} days={days} />
                <RunnerProblems records={records} jobs={jobs} snapshotAt={snapshotAt} />
            </div>
            <History
                records={history}
                runs={runs}
                snapshotAt={snapshotAt}
                filter={label}
                onClearFilter={() => navigate({ search: {}, resetScroll: false })}
            />
        </Shell>
    );
}
