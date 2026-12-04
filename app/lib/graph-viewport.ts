export const readableZoom = 0.8;

const margin = 16;
const fitShare = 0.9;

type Point = { x: number; y: number };
type Size = { width: number; height: number };

export function openingViewport(positions: ReadonlyMap<string, Point>, size: Size, box: Size, selected: string | undefined) {
    const points = [...positions.values()];
    const left = Math.min(...points.map(({ x }) => x));
    const top = Math.min(...points.map(({ y }) => y));
    const width = Math.max(...points.map(({ x }) => x)) + size.width - left;
    const height = Math.max(...points.map(({ y }) => y)) + size.height - top;
    if (Math.min((box.width * fitShare) / width, (box.height * fitShare) / height) >= readableZoom) return undefined;
    const chosen = selected === undefined ? undefined : positions.get(selected);
    const middle = chosen ? chosen.y + size.height / 2 : top + height / 2;
    return {
        x: chosen ? box.width / 2 - (chosen.x + size.width / 2) * readableZoom : margin - left * readableZoom,
        y: box.height / 2 - middle * readableZoom,
        zoom: readableZoom,
    };
}
