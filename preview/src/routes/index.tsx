import { useMemo, useState, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AttemptChart } from '~/components/dashboard/attempt-chart';
import { Fleet } from '~/components/dashboard/fleet';
import { History } from '~/components/dashboard/history';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { Summary } from '~/components/dashboard/summary';
import { Logo } from '~/components/ui/logo';
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio-group';
import { utc } from '~/lib/jobs';
import { useLimits } from '~/lib/limits';
import { snapshotQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/')({
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(snapshotQuery());
    },
    component: Dashboard,
});

function Dashboard(): ReactNode {
    const { data } = useSuspenseQuery(snapshotQuery());
    const { jobs, snapshotAt } = data;
    const limits = useLimits();
    const [days, setDays] = useState(7);
    const records = useMemo(() => {
        const from = Date.parse(`${snapshotAt.slice(0, 10)}T00:00:00Z`) - (days - 1) * 86_400_000;
        return jobs.filter((job) => Date.parse(job.createdAt) >= from && Date.parse(job.createdAt) <= Date.parse(snapshotAt));
    }, [jobs, snapshotAt, days]);
    return (
        <>
            <a href="#main" className="bg-card sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:p-3">
                Skip to dashboard
            </a>
            <header className="bg-night text-white">
                <div className="frame flex min-h-16 flex-wrap items-center justify-between gap-3 py-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <svg className="size-8 shrink-0" aria-hidden="true" viewBox="0 0 32 32">
                            <rect width="32" height="32" rx="7" fill="var(--brand-red)" />
                            <path d="m6 8 8 8-8 8h6l8-8-8-8zm10 0 8 8-8 8h5l8-8-8-8z" fill="var(--night)" />
                        </svg>
                        <span className="font-semibold tracking-tight">Cloudflare Actions Runner</span>
                    </div>
                    <LimitsDialog limits={limits} />
                </div>
            </header>
            <main id="main" className="frame space-y-4 pt-6 pb-7 sm:space-y-5 sm:pt-8">
                <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-4 pb-1">
                    <div>
                        <h1 className="text-[clamp(2.45rem,4.5vw,3.6rem)] leading-[1.05] font-semibold tracking-[-0.055em]">Runner overview</h1>
                        <p className="text-muted-foreground mt-2 text-sm">Job activity and compute for your self-hosted runners.</p>
                    </div>
                    <div className="flex flex-col items-start gap-2 sm:items-end">
                        <time dateTime={snapshotAt} className="text-muted-foreground text-xs">
                            As of {utc(snapshotAt)}
                        </time>
                        <RadioGroup
                            aria-label="UTC date range"
                            orientation="horizontal"
                            value={String(days)}
                            onValueChange={(value) => setDays(Number(value))}
                            className="bg-card flex gap-0 rounded-lg border p-0.5"
                        >
                            {[1, 7, 30].map((period) => (
                                <RadioGroupItem
                                    key={period}
                                    value={String(period)}
                                    className="text-muted-foreground hover:bg-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground aspect-auto h-auto min-h-9 w-auto rounded-md border-0 px-3 text-xs font-semibold shadow-none focus-visible:ring-[3px]"
                                >
                                    {period === 1 ? 'Today' : `${period} days`}
                                </RadioGroupItem>
                            ))}
                        </RadioGroup>
                    </div>
                </div>
                <Summary records={records} snapshotAt={snapshotAt} />
                <div className="grid gap-4 sm:gap-5 md:grid-cols-[1.55fr_1fr]">
                    <AttemptChart records={records} snapshotAt={snapshotAt} />
                    <Fleet jobs={jobs} snapshotAt={snapshotAt} concurrent={limits.concurrent} />
                </div>
                <History records={records} snapshotAt={snapshotAt} />
            </main>
            <footer className="bg-night mt-auto text-white">
                <div className="frame flex min-h-20 flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4">
                    <p className="text-sm text-white/80">A product built by Defective Code</p>
                    <a
                        href="https://defectivecode.com/"
                        aria-label="Defective Code website"
                        className="inline-flex min-h-11 w-36 items-center rounded"
                    >
                        <Logo />
                    </a>
                </div>
            </footer>
        </>
    );
}
