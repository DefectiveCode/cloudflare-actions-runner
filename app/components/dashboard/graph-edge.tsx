import { useCallback, useId, useState, type ReactNode, type SVGProps } from 'react';
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import type { EdgeStyle } from '~/lib/edge-style';
import type { DisplayState } from '~/lib/graph';

export type FlowEdge = Edge<{ state: DisplayState; still: boolean; edge: EdgeStyle }, 'flow'>;

const strokes: Partial<Record<DisplayState, string>> = {
    succeeded: 'color-mix(in srgb, var(--success) 55%, transparent)',
    failed: 'var(--destructive)',
};

const dashed: readonly DisplayState[] = ['waiting', 'not_run', 'skipped'];

const travellers: Partial<Record<DisplayState, string>> = {
    running: 'var(--success)',
    starting: 'var(--chart-warning)',
    queued: 'var(--wait)',
};

const colors = { success: 'var(--success)', brand: 'var(--brand)', warning: 'var(--chart-warning)', slate: 'var(--wait)' };

const fade = [
    [0, 0],
    [0.18, 1],
    [0.82, 1],
    [1, 0],
];

type StreakProps = SVGProps<SVGPathElement> & { from: number; to: number; duration: number; delay?: number };

function Streak({ from, to, duration, delay = 0, ...path }: StreakProps): ReactNode {
    const flow = useCallback(
        (element: SVGPathElement | null) => {
            if (!element) return;
            const animation = element.animate({ strokeDashoffset: [`${from}`, `${to}`] }, { duration, iterations: Infinity });
            animation.startTime = delay - duration;
            return () => animation.cancel();
        },
        [from, to, duration, delay]
    );
    return <path ref={flow} fill="none" pathLength={100} strokeLinecap="round" {...path} />;
}

function streaks({ variant, seconds, count, size, trail }: EdgeStyle, path: string, stroke: string): ReactNode {
    const duration = seconds * 1000;
    const spacing = 100 / count;
    const shared = { d: path, stroke };
    if (variant === 'comet') {
        const layers = [
            { length: trail * 0.15, width: size * 2.5, opacity: 0.2 },
            { length: trail, width: size * 0.5, opacity: 0.25 },
            { length: trail * 0.55, width: size * 0.75, opacity: 0.5 },
            { length: trail * 0.15, width: size, opacity: 1 },
        ];
        return Array.from({ length: count }, (_, comet) =>
            layers.map(({ length, width, opacity }, layer) => (
                <Streak
                    key={`${comet}-${layer}`}
                    {...shared}
                    strokeWidth={width}
                    strokeOpacity={opacity}
                    strokeDasharray={`${length} 300`}
                    from={length}
                    to={length - 100 - trail}
                    duration={duration}
                    delay={(comet * duration) / count}
                />
            ))
        );
    }
    const length = variant === 'stream' ? 0 : Math.min(trail, spacing * 0.9);
    return (
        <Streak {...shared} strokeWidth={size} strokeDasharray={`${length} ${spacing - length}`} from={spacing} to={0} duration={duration / count} />
    );
}

export function GraphEdge({ id, data, ...ends }: EdgeProps<FlowEdge>): ReactNode {
    const [path] = getBezierPath(ends);
    const { state, still, edge } = data!;
    const gradient = useId();
    const active = travellers[state];
    const [lastActive, setLastActive] = useState(active ?? 'var(--success)');
    if (active && active !== lastActive) setLastActive(active);
    const color = edge.color === 'state' ? (active ?? lastActive) : colors[edge.color];
    return (
        <>
            <BaseEdge
                id={id}
                path={path}
                data-state={state}
                style={{
                    stroke: strokes[state] ?? 'color-mix(in srgb, var(--muted-foreground) 45%, transparent)',
                    strokeWidth: 1.5,
                    strokeDasharray: dashed.includes(state) ? '5 5' : undefined,
                }}
            />
            {!still && edge.variant === 'dot' && active && (
                <circle r={edge.size / 2} style={{ fill: color }}>
                    <animateMotion dur={`${edge.seconds}s`} repeatCount="indefinite" path={path} />
                </circle>
            )}
            {!still && edge.variant !== 'dot' && (
                <g
                    data-flow={edge.variant}
                    style={{
                        opacity: active ? 1 : 0,
                        visibility: active ? 'visible' : 'hidden',
                        transition: 'opacity 500ms ease, visibility 500ms',
                        pointerEvents: 'none',
                    }}
                >
                    <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1={ends.sourceX} y1={0} x2={ends.targetX} y2={0}>
                        {fade.map(([offset, opacity]) => (
                            <stop key={offset} offset={offset} style={{ stopColor: color, stopOpacity: opacity, transition: 'stop-color 400ms' }} />
                        ))}
                    </linearGradient>
                    {streaks(edge, path, `url(#${gradient})`)}
                </g>
            )}
        </>
    );
}
