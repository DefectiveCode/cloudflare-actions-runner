import { useMemo, useState, type ReactNode } from 'react';
import { graphlib, layout } from '@dagrejs/dagre';
import { Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { countBy } from 'es-toolkit';
import { MotionConfig, useReducedMotion } from 'motion/react';
import { GraphStatus, stateLabel } from '~/components/dashboard/graph-status';
import type { GraphNode } from '~/lib/graph';
import { duration, secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';

const size = { width: 240, height: 76 };

type JobNode = Node<{ node: GraphNode; now: string; selected: boolean }, 'job'>;

function summary({ kind, status, conclusion, startedAt, completedAt, jobs }: GraphNode, now: string) {
    if (kind !== 'job' && jobs.length) {
        return Object.entries(countBy(jobs, (job) => stateLabel(job).toLowerCase()))
            .map(([label, count]) => `${count} ${label}`)
            .join(' · ');
    }
    const end = completedAt ?? (status === 'in_progress' ? now : null);
    const ran = startedAt && end;
    return `${stateLabel({ status, conclusion })}${ran ? ` · ${duration(secondsBetween(startedAt, end))}` : ''}`;
}

function JobCard({ data: { node, now, selected } }: NodeProps<JobNode>): ReactNode {
    return (
        <>
            <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
            <button
                type="button"
                aria-pressed={selected}
                style={size}
                className={cn(
                    'bg-card text-card-foreground nopan flex cursor-pointer flex-col justify-center gap-1.5 rounded-xl border px-3 text-left shadow-xs transition-colors duration-500',
                    selected && 'ring-ring ring-2',
                    node.status === 'in_progress' && 'border-success',
                    node.conclusion === 'failure' && 'border-destructive',
                    (node.status === 'waiting' || node.status === 'not_run' || node.conclusion === 'skipped') && 'border-dashed'
                )}
            >
                <span className="flex w-full items-center gap-2">
                    <GraphStatus status={node.status} conclusion={node.conclusion} />
                    <span className="truncate text-sm font-medium" title={node.name}>
                        {node.name}
                    </span>
                </span>
                <span className="text-muted-foreground w-full truncate text-xs tabular-nums">{summary(node, now)}</span>
            </button>
            <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
        </>
    );
}

const nodeTypes = { job: JobCard };

function arrange(structure: string) {
    const nodes: [string, readonly string[]][] = JSON.parse(structure);
    const graph = new graphlib.Graph().setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 56 }).setDefaultEdgeLabel(() => ({}));
    for (const [id] of nodes) graph.setNode(id, { ...size });
    for (const [id, needs] of nodes) for (const need of needs) graph.setEdge(need, id);
    layout(graph);
    return new Map(
        nodes.map(([id]) => {
            const { x, y } = graph.node(id);
            return [id, { x: x! - size.width / 2, y: y! - size.height / 2 }];
        })
    );
}

type CanvasProps = { nodes: readonly GraphNode[]; selected: string | undefined; onSelect: (id: string) => void };

export default function RunGraphCanvas({ nodes, selected, onSelect }: CanvasProps): ReactNode {
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(opened);
    const reduced = useReducedMotion();
    const [touch] = useState(() => matchMedia('(pointer: coarse)').matches);
    const structure = JSON.stringify(nodes.map(({ id, needs }) => [id, needs]));
    const positions = useMemo(() => arrange(structure), [structure]);
    return (
        <MotionConfig reducedMotion="user">
            <div className="bg-muted/40 h-[min(60dvh,32rem)] rounded-xl border">
                <ReactFlow
                    key={structure}
                    nodes={nodes.map((node): JobNode => ({
                        id: node.id,
                        type: 'job',
                        position: positions.get(node.id)!,
                        ...size,
                        data: { node, now, selected: node.id === selected },
                    }))}
                    edges={nodes.flatMap((node) =>
                        node.needs.map((need) => ({
                            id: `${need}>${node.id}`,
                            source: need,
                            target: node.id,
                            animated: node.status === 'in_progress' && !reduced,
                        }))
                    )}
                    nodeTypes={nodeTypes}
                    onNodeClick={(_, node) => onSelect(node.id)}
                    fitView
                    fitViewOptions={{ padding: 0.1, maxZoom: 1 }}
                    minZoom={0.2}
                    nodesDraggable={false}
                    nodesConnectable={false}
                    nodesFocusable={false}
                    edgesFocusable={false}
                    elementsSelectable={false}
                    selectionKeyCode={null}
                    panOnDrag={!touch}
                    zoomOnScroll={false}
                    zoomOnDoubleClick={false}
                    preventScrolling={false}
                />
            </div>
        </MotionConfig>
    );
}
