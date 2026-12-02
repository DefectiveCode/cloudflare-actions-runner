import type { ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';

export const graphBox = 'h-[min(60dvh,32rem)] rounded-xl border';
export const logBox = 'h-[min(70dvh,32rem)] rounded-lg';

const times = <T,>(count: number, render: (index: number) => T) => Array.from({ length: count }, (_, index) => render(index));

function Loading({ label, children, className = 'space-y-6 sm:space-y-10' }: { label: string; children: ReactNode; className?: string }): ReactNode {
    return (
        <div role="status" aria-label={label} className={className}>
            {children}
        </div>
    );
}

export function GraphSkeleton(): ReactNode {
    return (
        <div className="space-y-4 sm:space-y-5">
            <div className={`bg-background flex items-center justify-center gap-14 overflow-hidden p-6 ${graphBox}`}>
                {times(3, (column) => (
                    <div key={column} className="flex flex-col gap-6">
                        {times(column === 1 ? 3 : 1, (row) => (
                            <Skeleton key={row} className="h-19 w-40 rounded-xl sm:w-60" />
                        ))}
                    </div>
                ))}
            </div>
            <Skeleton className="h-4 w-full max-w-xl" />
        </div>
    );
}

export function LogSkeleton(): ReactNode {
    return (
        <div role="status" aria-label="Loading the log" className={`bg-muted overflow-hidden py-2 ${logBox}`}>
            {times(24, (line) => (
                <div key={line} className="flex h-5 items-center px-3">
                    <Skeleton className="bg-border h-3" style={{ width: `${35 + ((line * 17) % 55)}%` }} />
                </div>
            ))}
        </div>
    );
}

function PanelSkeleton(): ReactNode {
    return (
        <Card className="gap-3 px-4 py-4 shadow-none">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-10 w-full" />
            {times(3, (step) => (
                <Skeleton key={step} className="h-5 w-full" />
            ))}
            <LogSkeleton />
        </Card>
    );
}

export function RunSkeleton({ selected }: { selected: boolean }): ReactNode {
    return (
        <Loading label="Loading the run" className="space-y-4 sm:space-y-5">
            <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-[2.4rem] w-64" />
                <Skeleton className="h-5 w-80 max-w-full" />
                <Skeleton className="h-4 w-72 max-w-full" />
                <Skeleton className="h-8 w-96 max-w-full" />
            </div>
            <GraphSkeleton />
            {selected && <PanelSkeleton />}
        </Loading>
    );
}

export function DashboardSkeleton(): ReactNode {
    return (
        <Loading label="Loading the dashboard">
            <Skeleton className="h-16 w-72" />
            <Skeleton className="h-[4.25rem] w-full rounded-xl" />
            <Skeleton className="h-[33rem] w-full rounded-xl" />
            <Skeleton className="h-10 w-full" />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                {times(5, (card) => (
                    <Skeleton key={card} className="h-32 rounded-xl" />
                ))}
            </div>
            <Skeleton className="h-96 w-full rounded-xl" />
            <Card className="gap-0 overflow-hidden py-0">
                <Skeleton className="m-4 h-12 w-64" />
                {times(10, (row) => (
                    <div key={row} className="flex h-[5.25rem] items-center border-t px-5">
                        <Skeleton className="h-12 w-full" />
                    </div>
                ))}
            </Card>
        </Loading>
    );
}

export function HealthSkeleton(): ReactNode {
    return (
        <Loading label="Loading health">
            <Skeleton className="h-10 w-40" />
            {times(4, (card) => (
                <Skeleton key={card} className="h-40 w-full rounded-xl" />
            ))}
        </Loading>
    );
}
