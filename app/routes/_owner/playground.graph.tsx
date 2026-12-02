import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { CopyButton } from '~/components/app/copy-button';
import { Segmented } from '~/components/app/segmented';
import { Shell } from '~/components/app/shell';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Label } from '~/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Slider } from '~/components/ui/slider';
import { edgeColors, edgeControls, edgeDefaults, edgeVariants, runEdgeStyle, type EdgeStyle, type EdgeVariant } from '~/lib/edge-style';
import { displayStates, nodeState, stateLabels, type DisplayState } from '~/lib/graph';
import { everyNode, everyState, initialRun, mockDefinitions, mockNodes, setStates, timeline } from '~/lib/graph-playground';

const RunGraphCanvas = lazy(() => import('~/components/dashboard/run-graph'));

export const Route = createFileRoute('/_owner/playground/graph')({ ssr: false, component: Playground });

const stepMs = 1500;

const speeds = [
    ['0.5', '0.5×'],
    ['1', '1×'],
    ['2', '2×'],
    ['4', '4×'],
] as const;

function Playground(): ReactNode {
    const [run, setRun] = useState(initialRun);
    const [step, setStep] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState<(typeof speeds)[number][0]>('1');
    const [selected, setSelected] = useState<string>();
    const [variant, setVariant] = useState<EdgeVariant>(runEdgeStyle.variant);
    const [styles, setStyles] = useState(edgeDefaults);
    const style = styles[variant];
    const tune = (changes: Partial<EdgeStyle>) => setStyles((all) => ({ ...all, [variant]: { ...all[variant], ...changes } }));
    const advancing = playing && step < timeline.length;
    useEffect(() => {
        if (!advancing) return;
        const timer = window.setTimeout(
            () => {
                setRun((current) => setStates(current, timeline[step]));
                setStep(step + 1);
            },
            stepMs / Number(speed)
        );
        return () => window.clearTimeout(timer);
    }, [advancing, step, speed]);
    const reset = () => {
        setRun(initialRun());
        setStep(0);
        setPlaying(false);
    };
    const nodes = mockNodes(run);
    const snippet = `const edgeStyle: EdgeStyle = ${JSON.stringify(style, null, 4)};`;
    return (
        <Shell>
            <div>
                <p className="eyebrow">Playground</p>
                <h1 className="text-3xl font-semibold tracking-tight">Job graph animation</h1>
                <p className="text-muted-foreground mt-1 text-sm">
                    Mock data only. Nothing here calls GitHub or changes the run page. Flowing dash starts with the run page’s settings. Distances are
                    graph pixels at 100% zoom.
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    onClick={() => {
                        if (step >= timeline.length) reset();
                        setPlaying(!advancing);
                    }}
                >
                    {advancing ? 'Pause' : 'Play'}
                </Button>
                <Button variant="outline" onClick={reset}>
                    Reset
                </Button>
                <Button
                    variant="outline"
                    onClick={() => {
                        setPlaying(false);
                        setRun((current) => setStates(current, everyState));
                    }}
                >
                    Show every state
                </Button>
                <Segmented label="Playback speed" value={speed} options={speeds} onChange={setSpeed} />
                <span role="status" className="text-muted-foreground text-xs tabular-nums">
                    Step {step} of {timeline.length}
                </span>
            </div>
            <Segmented label="Edge animation" value={variant} options={edgeVariants} onChange={setVariant} />
            <Suspense fallback={<div className="bg-muted/40 h-[min(60dvh,32rem)] rounded-xl border" />}>
                <RunGraphCanvas nodes={nodes} selected={selected} onSelect={setSelected} onLogs={setSelected} edge={style} />
            </Suspense>
            <div className="grid gap-4 lg:grid-cols-2">
                <Card className="gap-3 py-4 shadow-none">
                    <CardContent className="space-y-3 px-4">
                        <h2 className="font-semibold">Edge settings</h2>
                        {edgeControls.map(({ key, label, min, max, step: increment, variants }) => (
                            <div key={key}>
                                <Label className="text-xs">
                                    {label}:{' '}
                                    <span className="tabular-nums">
                                        {(variants as readonly string[]).includes(variant) ? style[key] : 'not used'}
                                    </span>
                                </Label>
                                <Slider
                                    aria-label={label}
                                    min={min}
                                    max={max}
                                    step={increment}
                                    value={[style[key]]}
                                    disabled={!(variants as readonly string[]).includes(variant)}
                                    onValueChange={([value]) => tune({ [key]: value })}
                                />
                            </div>
                        ))}
                        <div className="flex items-center gap-2">
                            <Label htmlFor="edge-color" className="text-xs">
                                Colour
                            </Label>
                            <Select value={style.color} onValueChange={(color) => tune({ color: color as EdgeStyle['color'] })}>
                                <SelectTrigger id="edge-color" className="bg-card min-w-40">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(edgeColors).map(([value, label]) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <pre className="bg-muted overflow-x-auto rounded-lg p-3 text-xs">{snippet}</pre>
                        <CopyButton key={snippet} value={snippet} variant="outline" />
                    </CardContent>
                </Card>
                <Card className="gap-3 py-4 shadow-none">
                    <CardContent className="space-y-3 px-4">
                        <h2 className="font-semibold">Node states</h2>
                        <div className="grid gap-2 sm:grid-cols-2">
                            {mockDefinitions.map(({ id }) => (
                                <div key={id} className="flex items-center justify-between gap-2">
                                    <Label htmlFor={`state-${id}`}>{id}</Label>
                                    <Select
                                        value={nodeState(nodes.find((node) => node.id === id)!)}
                                        onValueChange={(state) => {
                                            setPlaying(false);
                                            setRun((current) => setStates(current, everyNode(id, state as DisplayState)));
                                        }}
                                    >
                                        <SelectTrigger id={`state-${id}`} size="sm" className="bg-card min-w-32">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {displayStates.map((state) => (
                                                <SelectItem key={state} value={state}>
                                                    {stateLabels[state]}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </Shell>
    );
}
