import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { graphlib, layout } from '@dagrejs/dagre';
import { Background, BackgroundVariant, Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { countBy } from 'es-toolkit';
import { MotionConfig, useReducedMotion } from 'motion/react';
import { GraphEdge, type FlowEdge } from '~/components/dashboard/graph-edge';
import { EstimateBar } from '~/components/dashboard/estimate-bar';
import { GraphStatus, StateGlyph, stateLabel } from '~/components/dashboard/graph-status';
import { graphBox } from '~/components/dashboard/skeletons';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { runEdgeStyle, type EdgeStyle } from '~/lib/edge-style';
import {
    childName,
    displayState,
    displayStates,
    edgeState,
    nodeState,
    stateLabels,
    type DisplayState,
    type GraphJob,
    type GraphNode,
} from '~/lib/graph';
import { combinedProgress } from '~/lib/estimate';
import { openingViewport } from '~/lib/graph-viewport';
import { secondsBetween } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';
import { duration, quantity } from '~/lib/format';

const size = { width: 240, height: 76 };

type JobNode = Node<{ node: GraphNode; now: string; selected: boolean; child: GraphJob | undefined; onLogs: (id: string) => void }, 'job'>;

const tones: Record<DisplayState, string> = {
    running: '[--strong:var(--success)] [--tone:var(--success)]',
    starting: '[--strong:var(--chart-warning)] [--tone:var(--chart-warning)]',
    failed: '[--strong:var(--destructive)] [--tone:var(--destructive)] bg-danger-surface',
    queued: '[--strong:var(--muted-foreground)] [--tone:color-mix(in_srgb,var(--muted-foreground)_70%,transparent)]',
    waiting: '[--strong:var(--muted-foreground)] [--tone:color-mix(in_srgb,var(--muted-foreground)_70%,transparent)] border-dashed outline-dashed',
    succeeded: '[--strong:var(--success)] [--tone:color-mix(in_srgb,var(--success)_70%,transparent)]',
    canceled: '[--strong:var(--muted-foreground)] [--tone:var(--muted-foreground)]',
    skipped:
        '[--strong:var(--muted-foreground)] [--tone:color-mix(in_srgb,var(--muted-foreground)_70%,transparent)] border-dashed outline-dashed opacity-60',
    not_run:
        '[--strong:var(--muted-foreground)] [--tone:color-mix(in_srgb,var(--muted-foreground)_70%,transparent)] border-dashed outline-dashed opacity-60',
};

const emphasized = 'border-transparent opacity-100 outline-3 -outline-offset-1';

const focused =
    'has-[>button:focus-visible]:border-transparent has-[>button:focus-visible]:opacity-100 has-[>button:focus-visible]:outline-3 has-[>button:focus-visible]:-outline-offset-1';

function summary({ kind, status, conclusion, startedAt, completedAt, jobs }: GraphNode, now: string) {
    if (kind !== 'job' && jobs.length) {
        const counts = countBy(jobs, displayState);
        return displayStates
            .filter((state) => counts[state])
            .map((state) => `${counts[state]} ${stateLabels[state].toLowerCase()}`)
            .join(' · ');
    }
    const state = displayState({ status, conclusion });
    if (state === 'queued') return 'Waiting for a runner';
    if (state === 'waiting') return 'Waiting on needs';
    const end = completedAt ?? (state === 'running' ? now : null);
    return `${stateLabel({ status, conclusion })}${startedAt && end ? ` · ${duration(Math.max(0, secondsBetween(startedAt, end)))}` : ''}`;
}

function nodeProgress({ jobs }: GraphNode, now: string) {
    if (!jobs.some((job) => job.status === 'in_progress')) return undefined;
    const measured = jobs.flatMap(({ estimate, startedAt, completedAt, status }) =>
        estimate && startedAt && (status === 'in_progress' || status === 'completed')
            ? [{ estimate, elapsed: Math.max(0, secondsBetween(startedAt, completedAt ?? now)) }]
            : []
    );
    return measured.length ? combinedProgress(measured) : undefined;
}

function JobCard({ data: { node, now, selected, child, onLogs } }: NodeProps<JobNode>): ReactNode {
    const progress = nodeProgress(node, now);
    const grouped = node.kind !== 'job' && node.jobs.length > 0;
    return (
        <>
            <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
            <div
                style={size}
                className={cn(
                    'bg-card text-card-foreground relative rounded-xl border border-(--tone) outline-0 outline-(--strong) shadow-xs transition-colors duration-500',
                    tones[nodeState(node)],
                    focused,
                    selected && emphasized
                )}
            >
                <button
                    type="button"
                    aria-pressed={selected}
                    className="nopan absolute inset-0 flex cursor-pointer flex-col justify-center gap-1.5 rounded-xl px-3 text-left focus-visible:outline-none"
                >
                    <span className="flex w-full items-center gap-2 pe-6">
                        <GraphStatus status={node.status} conclusion={node.conclusion} />
                        <span className="truncate text-sm font-medium" title={node.name}>
                            {node.name}
                        </span>
                        {grouped && <span className="text-muted-foreground shrink-0 text-xs">· {quantity(node.jobs.length, 'job')}</span>}
                    </span>
                    {grouped && selected && child ? (
                        <span className="bg-primary text-primary-foreground flex max-w-full items-center gap-1.5 self-start rounded px-1.5 py-0.5 text-xs">
                            <span className="truncate" title={child.name}>
                                {childName(node, child)}
                            </span>
                            <span className="shrink-0 opacity-75">· {stateLabel(child)}</span>
                        </span>
                    ) : (
                        <span
                            className={cn('text-muted-foreground w-full text-xs leading-4 tabular-nums', progress ? 'line-clamp-1' : 'line-clamp-2')}
                        >
                            {summary(node, now)}
                        </span>
                    )}
                </button>
                {progress && (
                    <div className="nopan pointer-events-none absolute inset-x-3 bottom-1.5" onClick={(event) => event.stopPropagation()}>
                        <EstimateBar progress={progress} className="h-1" />
                    </div>
                )}
                {node.jobs.length > 0 && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                className="nopan absolute top-1.5 right-1.5"
                                aria-label={`Logs for ${node.name}`}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onLogs(node.id);
                                }}
                            >
                                <Icon name="file-lines" size={12} />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>Logs</TooltipContent>
                    </Tooltip>
                )}
            </div>
            <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
        </>
    );
}

const nodeTypes = { job: JobCard };
const fitOptions = { padding: 0.1, maxZoom: 1 };
const edgeTypes = { flow: GraphEdge };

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

type CanvasProps = {
    nodes: readonly GraphNode[];
    selected: string | undefined;
    selectedJob?: GraphJob;
    onSelect: (id: string) => void;
    onLogs: (id: string) => void;
    edge?: EdgeStyle;
};

export default function RunGraphCanvas({ nodes, selected, selectedJob, onSelect, onLogs, edge = runEdgeStyle }: CanvasProps): ReactNode {
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(opened);
    const reduced = useReducedMotion();
    const [touch] = useState(() => matchMedia('(pointer: coarse)').matches);
    const [phone] = useState(() => matchMedia('(max-width: 639px)').matches);
    const frame = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = frame.current!;
        const leaveToPage = (event: TouchEvent) => event.touches.length < 2 && event.stopPropagation();
        element.addEventListener('touchstart', leaveToPage, { capture: true, passive: true });
        return () => element.removeEventListener('touchstart', leaveToPage, { capture: true });
    }, []);
    const structure = JSON.stringify(nodes.map(({ id, needs }) => [id, needs]));
    const positions = useMemo(() => arrange(structure), [structure]);
    return (
        <MotionConfig reducedMotion="user">
            <div ref={frame} className={cn('bg-card overflow-hidden', graphBox)}>
                <ReactFlow
                    key={structure}
                    forceColorMode="light"
                    nodes={nodes.map((node): JobNode => ({
                        id: node.id,
                        type: 'job',
                        position: positions.get(node.id)!,
                        ...size,
                        measured: size,
                        data: { node, now, selected: node.id === selected, child: node.id === selected ? selectedJob : undefined, onLogs },
                    }))}
                    edges={nodes.flatMap((node) =>
                        node.needs.map((need): FlowEdge => ({
                            id: `${need}>${node.id}`,
                            type: 'flow',
                            source: need,
                            target: node.id,
                            data: { state: edgeState(node), still: Boolean(reduced), edge },
                        }))
                    )}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    onNodeClick={(_, node) => onSelect(node.id)}
                    fitView={!phone}
                    fitViewOptions={fitOptions}
                    onInit={(flow) => {
                        if (!phone) return;
                        const box = { width: frame.current!.clientWidth, height: frame.current!.clientHeight };
                        const opening = openingViewport(positions, size, box, selected);
                        void (opening ? flow.setViewport(opening) : flow.fitView(fitOptions));
                    }}
                    minZoom={0.2}
                    nodesDraggable={false}
                    nodesConnectable={false}
                    nodesFocusable={false}
                    edgesFocusable={false}
                    elementsSelectable={false}
                    selectionKeyCode={null}
                    noPanClassName={touch ? 'nopan-pointer' : 'nopan'}
                    zoomOnScroll={false}
                    zoomOnDoubleClick={false}
                    preventScrolling={false}
                    proOptions={{ hideAttribution: true }}
                >
                    <Background variant={BackgroundVariant.Dots} color="var(--border)" gap={20} size={1.5} />
                </ReactFlow>
            </div>
            <ul aria-label="Legend" className="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
                {displayStates.map((state) => (
                    <li key={state} className="flex items-center gap-1.5">
                        <StateGlyph state={state} still />
                        {stateLabels[state]}
                    </li>
                ))}
            </ul>
        </MotionConfig>
    );
}
