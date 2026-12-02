export const edgeVariants = [
    ['dot', 'Current dot'],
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
    seconds: number;
    count: number;
    size: number;
    trail: number;
    color: keyof typeof edgeColors;
}>;

export const edgeDefaults: Record<EdgeVariant, EdgeStyle> = {
    dot: { variant: 'dot', seconds: 0.9, count: 1, size: 8, trail: 0, color: 'state' },
    stream: { variant: 'stream', seconds: 1.6, count: 8, size: 4, trail: 0, color: 'state' },
    comet: { variant: 'comet', seconds: 1.4, count: 1, size: 4, trail: 35, color: 'state' },
    dash: { variant: 'dash', seconds: 1.2, count: 3, size: 3, trail: 14, color: 'state' },
};

export const edgeControls = [
    { key: 'seconds', label: 'Travel time (seconds)', min: 0.4, max: 4, step: 0.1, variants: ['dot', 'stream', 'comet', 'dash'] },
    { key: 'count', label: 'Particles per edge', min: 1, max: 20, step: 1, variants: ['stream', 'comet', 'dash'] },
    { key: 'size', label: 'Size (px)', min: 1, max: 12, step: 0.5, variants: ['dot', 'stream', 'comet', 'dash'] },
    { key: 'trail', label: 'Trail length (% of edge)', min: 2, max: 80, step: 1, variants: ['comet', 'dash'] },
] as const;
