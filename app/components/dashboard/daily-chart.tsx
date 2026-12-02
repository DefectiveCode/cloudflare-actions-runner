import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { ClientOnly } from '@tanstack/react-router';
import { Bar, BarChart, CartesianGrid, ReferenceArea, XAxis, YAxis, type MouseHandlerDataParam } from 'recharts';
import { Segmented } from '~/components/app/segmented';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { ChartContainer, type ChartConfig } from '~/components/ui/chart';
import { buckets, money, type Records } from '~/lib/activity';
import { clock, quantity, shortDate } from '~/lib/jobs';

const config = {
    succeeded: { label: 'Succeeded', color: 'var(--chart-succeeded)' },
    failed: { label: 'Job failures', color: 'var(--chart-failed)' },
    problems: { label: 'Runner problems', color: 'var(--chart-problems)' },
    cost: { label: 'Estimated cost', color: 'var(--chart-cost)' },
} satisfies ChartConfig;

const measures = {
    jobs: ['succeeded', 'failed', 'problems'],
    cost: ['cost'],
} as const;

type Measure = keyof typeof measures;

export function DailyChart({ records, snapshotAt, days }: { records: Records; snapshotAt: string; days: number }): ReactNode {
    const [selected, setSelected] = useState<string | null>(null);
    const [measure, setMeasure] = useState<Measure>('jobs');
    const points = buckets(records, snapshotAt, days).map((bucket) => ({
        ...bucket,
        label: days === 1 ? `${clock(bucket.at).slice(0, 2)}:00` : shortDate(bucket.at),
    }));
    const found = points.findIndex((point) => point.label === selected);
    const index = found === -1 ? points.length - 1 : found;
    const point = points[index];
    const title = days === 1 ? 'Hour by hour' : 'Day by day';
    const select = ({ activeTooltipIndex }: MouseHandlerDataParam) => {
        if (activeTooltipIndex != null) setSelected(points[Number(activeTooltipIndex)].label);
    };
    const step = (event: KeyboardEvent) => {
        const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (offset) setSelected(points[Math.min(Math.max(index + offset, 0), points.length - 1)].label);
    };
    return (
        <Card role="region" aria-labelledby="chart-title" className="min-w-0 gap-3 py-4 sm:py-5">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 sm:px-5">
                <div>
                    <p className="eyebrow">Activity · UTC</p>
                    <CardTitle className="section-title mt-2">
                        <h2 id="chart-title">{title}</h2>
                    </CardTitle>
                </div>
                <Segmented
                    label="Chart measure"
                    value={measure}
                    options={[
                        ['jobs', 'Jobs'],
                        ['cost', 'Cost'],
                    ]}
                    onChange={setMeasure}
                />
            </CardHeader>
            <CardContent className="flex flex-1 flex-col px-4 sm:px-5">
                <div className="text-muted-foreground mb-2 flex flex-wrap gap-3 text-xs">
                    {measures[measure].map((key) => (
                        <span key={key} className="inline-flex items-center gap-1.5">
                            <i className="size-2 rounded-[2px]" style={{ background: config[key].color }} />
                            {config[key].label}
                        </span>
                    ))}
                </div>
                <div className="min-h-52 min-w-0 flex-1 cursor-pointer" onKeyDown={step}>
                    <ClientOnly>
                        <ChartContainer config={config} className="aspect-auto h-52 w-full" initialDimension={{ width: 320, height: 208 }}>
                            <BarChart
                                data={points}
                                title={`${title}. Tap a bar or focus the chart and use the left and right arrow keys for values.`}
                                accessibilityLayer
                                onMouseMove={select}
                                onClick={select}
                                margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                            >
                                <CartesianGrid vertical={false} stroke="var(--border)" />
                                <XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={12} />
                                <YAxis
                                    width={measure === 'cost' ? 44 : 28}
                                    allowDecimals={measure === 'cost'}
                                    tickFormatter={(value: number) => (measure === 'cost' ? `$${value.toFixed(2)}` : String(value))}
                                    axisLine={false}
                                    tickLine={false}
                                />
                                {measures[measure].map((key) => (
                                    <Bar
                                        key={key}
                                        dataKey={key}
                                        name={config[key].label}
                                        stackId={measure}
                                        fill={`var(--color-${key})`}
                                        stroke="var(--card)"
                                        strokeWidth={1}
                                        isAnimationActive={false}
                                    />
                                ))}
                                <ReferenceArea x1={point.label} x2={point.label} fill="var(--foreground)" fillOpacity={0.05} />
                            </BarChart>
                        </ChartContainer>
                    </ClientOnly>
                </div>
                <div role="status" className="bg-muted mt-2 flex min-h-14 flex-col justify-center gap-1 rounded-lg px-3 py-2.5 text-xs">
                    <strong>
                        {point.label}
                        {days === 1 && ' UTC'} · {money(point.cost)}
                    </strong>
                    <span className="text-muted-foreground">
                        {point.succeeded} succeeded · {quantity(point.failed, 'job failure')} · {quantity(point.problems, 'runner problem')} ·{' '}
                        {point.canceled} canceled
                    </span>
                </div>
            </CardContent>
        </Card>
    );
}
