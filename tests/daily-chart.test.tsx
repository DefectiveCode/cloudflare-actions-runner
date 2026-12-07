import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { buckets, type Records } from '../app/lib/activity';
import { chartPoints, cornerRadius, growMs } from '../app/lib/chart';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => false }));

const { DailyChart } = await import('../app/components/dashboard/daily-chart');

const zone = 'America/New_York';
const series = buckets({ jobs: [], launches: [] } as unknown as Records, '2026-11-01T08:00:00Z', 1, zone);

test('the repeated hour of a clock change gives two points with their own keys and labels', () => {
    const points = chartPoints(series, 1, zone);
    expect(points.map(({ label }) => label)).toEqual(['00:00', '01:00 EDT', '01:00 EST', '02:00', '03:00']);
    expect(new Set(points.map(({ at }) => at)).size).toBe(5);
});

test('the chart writes labels in the zone the snapshot was bucketed in, not the member’s', () => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    const markup = renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <DailyChart series={series} days={1} timeZone={zone} />
        </RouterContextProvider>
    );
    expect(markup).toContain('Activity · America/New_York');
    expect(markup).toContain('03:00');
});

test('the top corners round at about four pixels and scale down as bars get thinner, and the bars grow in 400ms', () => {
    expect([7, 12, 13, 24, 25, 30].map(cornerRadius)).toEqual([4, 4, 3, 3, 2, 2]);
    expect(growMs).toBe(400);
});
