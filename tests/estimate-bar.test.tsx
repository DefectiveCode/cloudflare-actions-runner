import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { EstimateBar } from '../app/components/dashboard/estimate-bar';
import { progressOf, progressText } from '../app/lib/estimate';

const render = (elapsed: number) => renderToStaticMarkup(<EstimateBar progress={progressOf(elapsed, { expectedSeconds: 100, samples: 3 })} />);

const segment = (markup: string, name: string) => markup.match(new RegExp(`<span[^>]*data-segment="${name}"[^>]*>`))?.[0];

test('an overrun splits the bar at the usual duration, scaled to elapsed time', () => {
    for (const [elapsed, usual] of [
        [125, '80%'],
        [400, '25%'],
    ] as const) {
        const markup = render(elapsed);
        expect(segment(markup, 'usual')).toContain(`style="width:${usual}"`);
        expect(segment(markup, 'usual')).toContain('bg-primary');
        expect(segment(markup, 'usual')).toContain('transition-[width] duration-1000 ease-linear motion-reduce:transition-none');
        expect(segment(markup, 'over')).toContain('flex-1');
        expect(segment(markup, 'over')).toContain('bg-warning');
        expect(segment(markup, 'over')).toContain('border-l-2');
        expect(markup).toContain(`aria-label="${progressText(progressOf(elapsed, { expectedSeconds: 100, samples: 3 }))}"`);
    }
});

test('a running bar stays one indicator', () => {
    const markup = render(40);
    expect(markup).toContain('style="width:40%"');
    expect(markup).toContain('transition-[width] duration-1000 ease-linear motion-reduce:transition-none');
    expect(markup).not.toContain('data-segment');
    expect(markup).not.toContain('bg-warning');
});
