import { expect, test } from 'bun:test';
import { Position } from '@xyflow/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GraphEdge } from '../app/components/dashboard/graph-edge';
import { TooltipProvider } from '../app/components/ui/tooltip';
import { edgeDefaults, edgeFade, edgeRhythm, edgeVariants, runEdgeStyle, type EdgeStyle } from '../app/lib/edge-style';
import { displayStates, nodeState, type DisplayState } from '../app/lib/graph';
import { everyState, initialRun, mockNodes, setStates, timeline } from '../app/lib/graph-playground';

const states = (run: ReturnType<typeof initialRun>) => Object.fromEntries(mockNodes(run).map((node) => [node.id, nodeState(node)]));

test('the every-state preset shows all nine states at once', () => {
    expect(Object.values(states(setStates(initialRun(), everyState))).sort()).toEqual([...displayStates].sort());
});

test('the timeline starts waiting, moves through launching and running, and ends with the failure left behind', () => {
    let run = initialRun();
    expect(new Set(Object.values(states(run)))).toEqual(new Set(['waiting']));
    const seen = new Set<DisplayState>();
    for (const step of timeline) {
        run = setStates(run, step);
        seen.add(states(run).setup).add(states(run).build);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['queued', 'starting', 'running', 'succeeded', 'waiting']));
    expect(states(run)).toMatchObject({ lint: 'failed', report: 'not_run', skipped: 'skipped', test: 'succeeded', deploy: 'succeeded' });
});

const render = (edge: EdgeStyle, state: DisplayState = 'running', still = false) =>
    renderToStaticMarkup(
        <svg>
            <GraphEdge
                id="a>b"
                source="a"
                target="b"
                sourceX={0}
                sourceY={0}
                targetX={100}
                targetY={40}
                sourcePosition={Position.Right}
                targetPosition={Position.Left}
                data={{ state, still, edge }}
            />
        </svg>
    );

test('the run page uses the chosen flowing dash, and nothing is left of the old dot', () => {
    expect(runEdgeStyle).toEqual({ variant: 'dash', speed: 75, spacing: 96, size: 2.5, trail: 20, color: 'state' });
    expect(edgeDefaults.dash).toBe(runEdgeStyle);
    const markup = render(runEdgeStyle);
    expect(markup).toContain('data-flow="dash"');
    expect(markup).toContain('stroke-dasharray="20 76"');
    expect(markup).toContain('stroke-width="2.5"');
    expect(markup).not.toMatch(/animateMotion|<circle/);
    expect(edgeRhythm(runEdgeStyle).duration).toBe(1280);
});

test('edges stay mounted and fade out instead of being removed when they go quiet, and reduced motion draws none', () => {
    for (const [variant] of edgeVariants) {
        expect(render(edgeDefaults[variant])).toContain('opacity:1;visibility:visible');
        expect(render(edgeDefaults[variant], 'succeeded')).toContain('opacity:0;visibility:hidden');
        expect(render(edgeDefaults[variant], 'running', true)).not.toContain('data-flow');
    }
});

test('speed and spacing set the rhythm in pixels, so every edge moves at the same rate with the same gaps', () => {
    for (const variant of ['stream', 'comet', 'dash'] as const) {
        const style = { ...edgeDefaults[variant], speed: 80, spacing: 40 };
        const { duration, length } = edgeRhythm(style);
        expect([duration, style.spacing / (duration / 1000)]).toEqual([500, 80]);
        expect(length).toBeLessThan(style.spacing);
        const dashes = [...render(style).matchAll(/stroke-dasharray="([\d.]+) ([\d.]+)"/g)];
        expect(dashes.length).toBeGreaterThan(0);
        for (const [, dash, gap] of dashes) expect(Number(dash) + Number(gap)).toBeCloseTo(40, 6);
        expect(render(style)).not.toContain('pathLength');
    }
    expect(edgeRhythm({ ...edgeDefaults.comet, spacing: 50, trail: 90 }).length).toBe(45);
    expect(edgeRhythm({ ...edgeDefaults.stream, trail: 90 }).length).toBe(0);
});

test('particles fade over the same distance on long and short edges, and never past the middle of a tiny one', () => {
    expect(edgeFade(0, 240)[1][0]).toBeCloseTo(0.1, 6);
    expect(edgeFade(0, 96)[1][0]).toBeCloseTo(0.25, 6);
    expect(edgeFade(0, 30)[1][0]).toBe(0.45);
});

test('the graph canvas stays light whatever the system colour scheme is', async () => {
    globalThis.matchMedia ??= () => ({ matches: false }) as MediaQueryList;
    const { default: RunGraphCanvas } = await import('../app/components/dashboard/run-graph');
    const markup = renderToStaticMarkup(
        <TooltipProvider>
            <RunGraphCanvas nodes={mockNodes(initialRun())} selected={undefined} onSelect={() => {}} onLogs={() => {}} />
        </TooltipProvider>
    );
    expect(markup).toMatch(/class="react-flow light[ "]|class="[^"]*\breact-flow\b[^"]*\blight\b/);
});
