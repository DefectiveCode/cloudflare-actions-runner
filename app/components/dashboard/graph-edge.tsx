import type { ReactNode } from 'react';
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import type { DisplayState } from '~/lib/graph';

export type FlowEdge = Edge<{ state: DisplayState; still: boolean }, 'flow'>;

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

export function GraphEdge({ id, data, ...ends }: EdgeProps<FlowEdge>): ReactNode {
    const [path] = getBezierPath(ends);
    const { state, still } = data!;
    const traveller = !still && travellers[state];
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
            {traveller && (
                <circle r={4} style={{ fill: traveller }}>
                    <animateMotion dur="0.9s" repeatCount="indefinite" path={path} />
                </circle>
            )}
        </>
    );
}
