import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ClientOnly } from '@tanstack/react-router';
import { useReducedMotion } from 'motion/react';
import { Bar, BarChart, BarStack, CartesianGrid, ReferenceArea, XAxis, YAxis, type MouseHandlerDataParam } from 'recharts';
import { Segmented } from '~/components/app/segmented';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { ChartContainer, type ChartConfig } from '~/components/ui/chart';
import { type Bucket } from '~/lib/activity';
import { chartPoints, cornerRadius, growMs } from '~/lib/chart';
import { formatCount, money, quantity } from '~/lib/format';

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

export function DailyChart({ series, days, timeZone }: { series: readonly Bucket[]; days: number; timeZone: string }): ReactNode {
    const [selected, setSelected] = useState<string | null>(null);
    const [measure, setMeasure] = useState<Measure>('jobs');
    const points = useMemo(() => chartPoints(series, days, timeZone), [series, days, timeZone]);
    const reduced = useReducedMotion();
    const animationKey = `${days}-${measure}`;
    const [settled, setSettled] = useState<string | null>(null);
    const animate = !reduced && settled !== animationKey;
    const radius = cornerRadius(points.length);
    const labels = new Map(points.map(({ at, label }) => [at, label]));
    const found = points.findIndex((point) => point.at === selected);
    const index = found === -1 ? points.length - 1 : found;
    const point = points[index];
    const title = days === 1 ? 'Hour by hour' : 'Day by day';
    const idle = points.every(({ run, problems, cost }) => !run && !problems && !cost);
    const select = ({ activeTooltipIndex }: MouseHandlerDataParam) => {
        if (activeTooltipIndex != null) setSelected(points[Number(activeTooltipIndex)].at);
    };
    const step = (event: KeyboardEvent) => {
        const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (offset) setSelected(points[Math.min(Math.max(index + offset, 0), points.length - 1)].at);
    };
    return (
        <Card role="region" aria-labelledby="chart-title" className="min-w-0">
            <CardHeader className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                    <p className="eyebrow wrap-anywhere">Activity · {timeZone}</p>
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
            <CardContent className="flex flex-1 flex-col">
                <div className="text-muted-foreground mb-2 flex flex-wrap gap-3 text-xs">
                    {measures[measure].map((key) => (
                        <span key={key} className="inline-flex items-center gap-1.5">
                            <i className="size-2 rounded-[2px]" style={{ background: config[key].color }} />
                            {config[key].label}
                        </span>
                    ))}
                </div>
                <div className="min-h-52 min-w-0 flex-1 cursor-pointer" onKeyDown={step}>
                    {idle ? (
                        <p className="text-muted-foreground grid h-52 place-items-center text-center text-sm">No activity in this period.</p>
                    ) : (
                        <ClientOnly>
                            <ChartContainer config={config} className="aspect-auto h-52 w-full" initialDimension={{ width: 320, height: 208 }}>
                                <BarChart
                                    key={animationKey}
                                    data={points}
                                    title={`${title}. Tap a bar or focus the chart and use the left and right arrow keys for values.`}
                                    accessibilityLayer
                                    onMouseMove={select}
                                    onClick={select}
                                    margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                                >
                                    <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.55} />
                                    <XAxis
                                        dataKey="at"
                                        tickFormatter={(at: string) => labels.get(at)!}
                                        axisLine={false}
                                        tickLine={false}
                                        minTickGap={12}
                                    />
                                    <YAxis
                                        width="auto"
                                        allowDecimals={measure === 'cost'}
                                        tickFormatter={measure === 'cost' ? money : formatCount}
                                        axisLine={false}
                                        tickLine={false}
                                    />
                                    <BarStack radius={[radius, radius, 0, 0]}>
                                        {measures[measure].map((key, index) => (
                                            <Bar
                                                key={key}
                                                dataKey={key}
                                                name={config[key].label}
                                                fill={`var(--color-${key})`}
                                                stroke="var(--card)"
                                                strokeWidth={1}
                                                isAnimationActive={animate}
                                                animationDuration={growMs}
                                                animationEasing="ease-out"
                                                onAnimationEnd={index === 0 ? () => setSettled(animationKey) : undefined}
                                            />
                                        ))}
                                    </BarStack>
                                    <ReferenceArea x1={point.at} x2={point.at} fill="var(--foreground)" fillOpacity={0.05} />
                                </BarChart>
                            </ChartContainer>
                        </ClientOnly>
                    )}
                </div>
                <div role="status" className="bg-muted mt-2 flex min-h-14 flex-col justify-center gap-1 rounded-lg px-3 py-2.5 text-xs">
                    <strong>
                        {point.label} · {money(point.cost)}
                    </strong>
                    <span className="text-muted-foreground">
                        {formatCount(point.succeeded)} succeeded · {quantity(point.failed, 'job failure')} ·{' '}
                        {quantity(point.problems, 'runner problem')} · {formatCount(point.canceled)} canceled
                    </span>
                </div>
            </CardContent>
        </Card>
    );
}
