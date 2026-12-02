import { useCallback, useId, useState, type ReactNode, type SVGProps } from 'react';
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import { edgeFade, edgeRhythm, type EdgeStyle } from '~/lib/edge-style';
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

type StreakProps = SVGProps<SVGPathElement> & { length: number; spacing: number; duration: number };

function Streak({ length, spacing, duration, ...path }: StreakProps): ReactNode {
    const flow = useCallback(
        (element: SVGPathElement | null) => {
            if (!element) return;
            const animation = element.animate({ strokeDashoffset: [`${length}`, `${length - spacing}`] }, { duration, iterations: Infinity });
            animation.startTime = -duration;
            return () => animation.cancel();
        },
        [length, spacing, duration]
    );
    return <path ref={flow} fill="none" strokeLinecap="round" strokeDasharray={`${length} ${spacing - length}`} {...path} />;
}

function streaks(edge: EdgeStyle, path: string, stroke: string): ReactNode {
    const { variant, size, spacing } = edge;
    const { duration, length } = edgeRhythm(edge);
    const layers =
        variant === 'comet'
            ? [
                  { share: 0.15, width: size * 2.5, opacity: 0.2 },
                  { share: 1, width: size * 0.5, opacity: 0.25 },
                  { share: 0.55, width: size * 0.75, opacity: 0.5 },
                  { share: 0.15, width: size, opacity: 1 },
              ]
            : [{ share: 1, width: size, opacity: 1 }];
    return layers.map(({ share, width, opacity }, layer) => (
        <Streak
            key={layer}
            d={path}
            stroke={stroke}
            strokeWidth={width}
            strokeOpacity={opacity}
            length={length * share}
            spacing={spacing}
            duration={duration}
        />
    ));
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
                    <animateMotion dur="0.9s" repeatCount="indefinite" path={path} />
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
                        {edgeFade(ends.sourceX, ends.targetX).map(([offset, opacity], index) => (
                            <stop key={index} offset={offset} style={{ stopColor: color, stopOpacity: opacity, transition: 'stop-color 400ms' }} />
                        ))}
                    </linearGradient>
                    {streaks(edge, path, `url(#${gradient})`)}
                </g>
            )}
        </>
    );
}
