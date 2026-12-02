export const edgeVariants = [
    ['dot', 'Current dot (live)'],
    ['stream', 'Stream'],
    ['comet', 'Comet'],
    ['dash', 'Flowing dash'],
] as const;

export type EdgeVariant = (typeof edgeVariants)[number][0];

export const edgeColors = {
    state: 'Match state',
    success: 'Green',
    brand: 'Brand red',
    warning: 'Amber',
    slate: 'Slate',
};

export type EdgeStyle = Readonly<{
    variant: EdgeVariant;
    speed: number;
    spacing: number;
    size: number;
    trail: number;
    color: keyof typeof edgeColors;
}>;

export const edgeDefaults: Record<EdgeVariant, EdgeStyle> = {
    dot: { variant: 'dot', speed: 0, spacing: 0, size: 8, trail: 0, color: 'state' },
    stream: { variant: 'stream', speed: 90, spacing: 18, size: 4, trail: 0, color: 'state' },
    comet: { variant: 'comet', speed: 100, spacing: 140, size: 4, trail: 50, color: 'state' },
    dash: { variant: 'dash', speed: 120, spacing: 48, size: 3, trail: 20, color: 'state' },
};

export const edgeControls = [
    { key: 'speed', label: 'Speed (px/s)', min: 20, max: 300, step: 5, variants: ['stream', 'comet', 'dash'] },
    { key: 'spacing', label: 'Spacing (px)', min: 8, max: 300, step: 2, variants: ['stream', 'comet', 'dash'] },
    { key: 'size', label: 'Size (px)', min: 1, max: 12, step: 0.5, variants: ['dot', 'stream', 'comet', 'dash'] },
    { key: 'trail', label: 'Tail or segment length (px)', min: 2, max: 150, step: 2, variants: ['comet', 'dash'] },
] as const;

export function edgeRhythm({ variant, speed, spacing, trail }: EdgeStyle) {
    return { duration: (spacing / speed) * 1000, length: variant === 'stream' ? 0 : Math.min(trail, spacing * 0.9) };
}

export function edgeFade(sourceX: number, targetX: number, fadePx = 24) {
    const edge = Math.min(0.45, fadePx / Math.abs(targetX - sourceX));
    return [
        [0, 0],
        [edge, 1],
        [1 - edge, 1],
        [1, 0],
    ];
}
