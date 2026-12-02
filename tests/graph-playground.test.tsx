import { expect, test } from 'bun:test';
import { Position } from '@xyflow/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GraphEdge } from '../app/components/dashboard/graph-edge';
import { edgeDefaults, edgeVariants, type EdgeStyle } from '../app/lib/edge-style';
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

test('the run page keeps its current dot by default, and no variant moves under reduced motion', () => {
    expect(render(edgeDefaults.dot)).toContain('<circle r="4" style="fill:var(--success)"><animateMotion dur="0.9s" repeatCount="indefinite"');
    expect(render(edgeDefaults.dot, 'succeeded')).not.toContain('<circle');
    for (const [variant] of edgeVariants) {
        const markup = render(edgeDefaults[variant], 'running', true);
        expect(markup).not.toMatch(/animateMotion|data-flow/);
    }
});

test('flowing variants stay mounted and fade out instead of being removed when an edge goes quiet', () => {
    for (const variant of ['stream', 'comet', 'dash'] as const) {
        expect(render(edgeDefaults[variant])).toContain('opacity:1;visibility:visible');
        expect(render(edgeDefaults[variant], 'succeeded')).toContain('opacity:0;visibility:hidden');
    }
});
