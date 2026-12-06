import { expect, test } from 'bun:test';
import { openingViewport, readableZoom } from '../app/lib/graph-viewport';

const size = { width: 240, height: 76 };
const box = { width: 356, height: 400 };
const positions = new Map([
    ['lint', { x: 0, y: 50 }],
    ['build', { x: 296, y: 0 }],
    ['deploy', { x: 592, y: 50 }],
]);

test('a graph that fits readably is left to fit itself', () => {
    expect(openingViewport(new Map([['lint', { x: 0, y: 0 }]]), size, box, undefined)).toBeUndefined();
});

test('a graph too wide for a phone opens at a readable zoom on its first jobs', () => {
    expect(readableZoom).toBe(0.8);
    expect(openingViewport(positions, size, box, undefined)).toEqual({ x: 16, y: 200 - 63 * 0.8, zoom: 0.8 });
});

test('a selected node is centred instead of the start', () => {
    expect(openingViewport(positions, size, box, 'deploy')).toEqual({ x: 178 - 712 * 0.8, y: 200 - 88 * 0.8, zoom: 0.8 });
});
