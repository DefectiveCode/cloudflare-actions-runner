import { useId, type ComponentProps, type ReactNode } from 'react';
import * as RechartsPrimitive from 'recharts';
import { cn } from '~/lib/utils';

export type ChartConfig = Record<string, { label: ReactNode; color: string }>;

function ChartContainer({
    id,
    className,
    children,
    config,
    initialDimension = { width: 320, height: 200 },
    ...props
}: ComponentProps<'div'> & {
    config: ChartConfig;
    children: ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>['children'];
    initialDimension?: { width: number; height: number };
}): ReactNode {
    const uniqueId = useId();
    const chartId = `chart-${id ?? uniqueId.replace(/[^a-zA-Z0-9-]/g, '')}`;

    return (
        <div
            data-slot="chart"
            data-chart={chartId}
            className={cn(
                "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted flex aspect-video justify-center text-xs [&_.recharts-layer]:outline-hidden [&_.recharts-surface]:outline-hidden",
                className
            )}
            {...props}
        >
            <ChartStyle id={chartId} config={config} />
            <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>{children}</RechartsPrimitive.ResponsiveContainer>
        </div>
    );
}

function ChartStyle({ id, config }: { id: string; config: ChartConfig }): ReactNode {
    const colors = Object.entries(config)
        .map(([key, item]) => `--color-${key}: ${item.color};`)
        .join('');

    return <style dangerouslySetInnerHTML={{ __html: `[data-chart=${id}] {${colors}}` }} />;
}

const ChartTooltip = RechartsPrimitive.Tooltip;

export { ChartContainer, ChartStyle, ChartTooltip };
