import { useState, type ReactNode } from 'react';
import { ClientOnly } from '@tanstack/react-router';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { ChartContainer, ChartTooltip, type ChartConfig } from '~/components/ui/chart';
import { duration, runtime, shortDate, wait } from '~/lib/jobs';
import type { Job } from '../../../proof';

const config = {
    wait: { label: 'In queue', color: 'var(--wait)' },
    execution: { label: 'Executing', color: 'var(--brand-red)' },
} satisfies ChartConfig;

export function AttemptChart({ records, snapshotAt }: { records: readonly Job[]; snapshotAt: string }): ReactNode {
    const [readout, setReadout] = useState<HTMLDivElement | null>(null);
    const [trigger, setTrigger] = useState<'click' | 'hover'>('hover');
    const points = records.map((job) => ({ job, label: `Attempt ${job.attempt}`, wait: wait(job, snapshotAt), execution: runtime(job, snapshotAt) }));
    return (
        <Card role="region" aria-labelledby="chart-title" className="min-w-0 gap-3 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 sm:px-5">
                <div>
                    <p className="eyebrow">Performance</p>
                    <CardTitle className="mt-2 text-xl">
                        <h2 id="chart-title">Time by attempt</h2>
                    </CardTitle>
                </div>
                <div className="text-muted-foreground flex flex-wrap gap-3 text-xs">
                    {Object.entries(config).map(([key, item]) => (
                        <span key={key} className="inline-flex items-center gap-1.5">
                            <i className="size-2 rounded-sm" style={{ background: item.color }} />
                            {item.label}
                        </span>
                    ))}
                </div>
            </CardHeader>
            <CardContent className="px-4 sm:px-5">
                {points.length ? (
                    <>
                        <div
                            className="h-32 min-w-0 cursor-pointer"
                            onPointerOverCapture={(event) => setTrigger(event.pointerType === 'mouse' ? 'hover' : 'click')}
                            onPointerDownCapture={(event) => setTrigger(event.pointerType === 'mouse' ? 'hover' : 'click')}
                            onKeyDownCapture={() => setTrigger('hover')}
                        >
                            <ClientOnly>
                                <ChartContainer config={config} className="aspect-auto h-full w-full" initialDimension={{ width: 320, height: 128 }}>
                                    <BarChart
                                        data={points}
                                        layout="vertical"
                                        title="Time by attempt. Tap a bar or focus the chart and use the left and right arrow keys for values."
                                        accessibilityLayer
                                        margin={{ top: 2, right: 12, bottom: 0, left: 0 }}
                                        barSize={18}
                                    >
                                        <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="3 4" />
                                        <XAxis
                                            type="number"
                                            height={25}
                                            tickFormatter={(value: number) => `${value}s`}
                                            tickCount={5}
                                            axisLine={false}
                                            tickLine={false}
                                        />
                                        <YAxis type="category" dataKey="label" width={84} axisLine={false} tickLine={false} />
                                        <Bar dataKey="wait" name="In queue" stackId="time" fill="var(--color-wait)" isAnimationActive={false} />
                                        <Bar
                                            dataKey="execution"
                                            name="Executing"
                                            stackId="time"
                                            fill="var(--color-execution)"
                                            isAnimationActive={false}
                                        />
                                        {readout && (
                                            <ChartTooltip
                                                active
                                                portal={readout}
                                                wrapperStyle={{ visibility: 'visible' }}
                                                trigger={trigger}
                                                defaultIndex={points.length - 1}
                                                cursor={{ fill: 'var(--wait)', opacity: 0.08 }}
                                                isAnimationActive={false}
                                                content={({ activeIndex }) => {
                                                    const point = points[Number(activeIndex ?? points.length - 1)];
                                                    if (!point) return null;
                                                    return (
                                                        <div
                                                            role="status"
                                                            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs"
                                                        >
                                                            <strong>
                                                                {shortDate(point.job.createdAt)} · {point.label}
                                                            </strong>
                                                            <span className="text-muted-foreground">
                                                                {duration(point.wait)}{' '}
                                                                {point.execution !== null
                                                                    ? `in queue · ${duration(point.execution)} executing`
                                                                    : point.job.conclusion === 'cancelled'
                                                                      ? 'in queue before cancellation · never started'
                                                                      : 'in queue · not started'}
                                                            </span>
                                                        </div>
                                                    );
                                                }}
                                            />
                                        )}
                                    </BarChart>
                                </ChartContainer>
                            </ClientOnly>
                        </div>
                        <div ref={setReadout} className="bg-muted mt-2 min-h-10 rounded-lg px-3 py-2.5" />
                    </>
                ) : (
                    <p className="text-muted-foreground py-9 text-sm">No attempts in this period.</p>
                )}
            </CardContent>
        </Card>
    );
}
