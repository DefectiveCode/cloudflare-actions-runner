import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { branchUrl } from '../app/lib/jobs';
import { history } from '../app/lib/playground/activity';
import { TooltipProvider } from '../app/components/ui/tooltip';
import type { Change, Period, Snapshot } from '../app/lib/activity';
import { historyRows, type HistoryQuery, type HistoryRows, type HistoryView } from '../app/lib/search';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => false }));

const { History } = await import('../app/components/dashboard/history');

const job = (id: number, name: string, conclusion: string, createdAt = '2026-12-01T10:00:00Z') => ({
    id,
    repoId: 5,
    runId: 7,
    attempt: 1,
    name,
    repository: 'owner/repository',
    branch: 'main',
    htmlUrl: 'https://github.com/owner/repository/actions/runs/7/job/1',
    status: 'completed',
    conclusion,
    createdAt,
    startedAt: null,
    completedAt: '2026-12-01T10:01:00Z',
    runnerId: null,
    headSha: 'abcdef0123',
    label: 'label',
    profile: 'standard-1',
    steps: [],
});

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const change = {
    key: '5#17',
    repoId: 5,
    runId: 9,
    repository: 'owner/repository',
    branch: 'feature',
    pullRequest: { number: 17, title: 'Add rate limiter' },
    sha: 'abcdef0123',
    workflows: 2,
    activeAt: '2026-12-01T10:01:00Z',
    seconds: 65,
    outcome: 'Failed',
} satisfies Change;

const snapshot = {
    snapshotAt: '2026-12-02T10:00:00Z',
    timeZone: 'UTC',
    jobs: [job(1, 'finished-job', 'success'), job(2, 'broken-job', 'failure'), job(3, 'old-job', 'success', '2026-11-10T10:00:00Z')],
    launches: [],
    runs: { 'owner/repository/7/1': {} },
    changes: [change, { ...change, key: '5:main', branch: 'main', pullRequest: undefined, outcome: 'Succeeded' }],
} as unknown as Snapshot;

const rows = (view: HistoryView, query: Partial<HistoryQuery> = {}) => historyRows(snapshot, { days: 7, view, ...query });

const names = (query: Partial<HistoryQuery>) => rows('jobs', query).jobs.map(({ job: found }) => found.name);

const render = (view: HistoryView, outcome?: string, data = rows(view, { outcome })) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <History days={7} view={view} onViewChange={() => {}} rows={data} outcome={outcome} onOutcome={() => {}} />
            </TooltipProvider>
        </RouterContextProvider>
    );

test('job and pull request history show ten rows per page', () => {
    for (const view of ['jobs', 'pulls'] as const) {
        const markup = render(view, undefined, history.many);
        expect(markup.match(/ data-primary="/g)).toHaveLength(10);
        expect(markup).toContain('page 1 of 4');
    }
});

test('a job row opens its run with that job selected', () => {
    const markup = render('jobs');
    expect(markup).toContain('href="/runs/5/7?job=1"');
    expect(markup).not.toContain('Add rate limiter');
});

test('a pull request row opens the run chosen for it and shows its outcome', () => {
    const markup = render('pulls', 'Failed');
    expect(markup).toContain('href="/runs/5/9"');
    expect(markup).toContain('Add rate limiter');
    expect(markup).toContain('href="https://github.com/owner/repository/pull/17"');
    expect(markup).toContain('href="https://github.com/owner/repository"');
    expect(markup).toContain('href="https://github.com/owner/repository/commit/abcdef0123"');
    expect(markup).not.toMatch(/<(a|button)\b(?:(?!<\/\1>).)*<(a|button)\b/);
    expect(markup).toContain('2 workflows');
    expect(markup).toContain('Failed');
    expect(markup).not.toContain('finished-job');
});

test('branch links encode each path segment and keep the slashes', () => {
    expect(branchUrl('owner/repository', 'feat/100%#1 ?x')).toBe('https://github.com/owner/repository/tree/feat/100%25%231%20%3Fx');
});

test('each row has one primary link stretched over it, a branch row shows only the chevron, and GitHub links sit above', () => {
    for (const view of ['jobs', 'pulls'] as const) {
        const markup = render(view, view === 'jobs' ? 'Succeeded' : 'Failed');
        expect(markup.match(/ data-primary="/g)).toHaveLength(1);
        expect(markup).toContain('after:inset-0');
        expect(markup).toContain('[clip-path:inset(0)]');
        expect(markup).not.toContain('Latest run<');
    }
});

test('one outcome narrows each view on the server, and an unknown or other-view outcome shows all', () => {
    expect(names({})).toEqual(['broken-job', 'finished-job']);
    expect(names({ outcome: 'Job failed' })).toEqual(['broken-job']);
    expect(names({ outcome: 'Canceled' })).toEqual([]);
    expect(names({ outcome: 'Failed' })).toEqual(['broken-job', 'finished-job']);
    expect(rows('pulls', { outcome: 'Succeeded' }).changes.map(({ key }) => key)).toEqual(['5:main']);
    expect(rows('pulls', { outcome: 'Job failed' }).changes).toHaveLength(2);
});

test('jobs stay inside the chosen period', () => {
    expect(names({})).not.toContain('old-job');
    expect(names({ days: 30 })).toContain('old-job');
});

test('the outcome filter is one dropdown with no separate label', () => {
    const markup = render('jobs');
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('aria-label="Outcome"');
    expect(markup).not.toContain('aria-pressed');
});

test('a failed load shows the error with a retry instead of loading forever', () => {
    const pending = (error: Error | null) =>
        renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <History
                        days={7}
                        view="jobs"
                        onViewChange={() => {}}
                        rows={undefined}
                        error={error}
                        onRetry={() => {}}
                        outcome="Canceled"
                        onOutcome={() => {}}
                    />
                </TooltipProvider>
            </RouterContextProvider>
        );
    const failed = pending(new Error('Network down'));
    expect(failed).toContain('role="alert"');
    expect(failed).toContain('History could not be loaded.');
    expect(failed).toContain('Try again');
    expect(failed).not.toContain('Loading history');
    expect(pending(null)).toContain('aria-label="Loading history"');
    expect(pending(null)).not.toContain('Try again');
});

test('an empty history says whether a filter emptied it, and only rows get a pager', () => {
    const show = (rows: HistoryRows | undefined, view: HistoryView, outcome?: string, days: Period = 7) =>
        renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <History days={days} view={view} onViewChange={() => {}} rows={rows} outcome={outcome} onOutcome={() => {}} />
                </TooltipProvider>
            </RouterContextProvider>
        );
    const none: HistoryRows = { view: 'pulls', snapshotAt: '2026-12-01T12:00:00Z', changes: [], jobs: [] };
    expect(show(none, 'pulls')).toContain('No pull requests in the last 7 days.');
    expect(show(none, 'jobs')).toContain('No finished jobs in the last 7 days.');
    expect(show(none, 'pulls', 'Failed', 1)).toContain('No pull requests match these filters today.');
    expect(show(none, 'jobs', 'Canceled')).toContain('No jobs match these filters in the last 7 days.');
    expect(show(none, 'jobs', undefined, 1)).toContain('No finished jobs today.');
    for (const markup of [show(none, 'pulls'), show(undefined, 'pulls')]) expect(markup).not.toContain('History pages');
    expect(render('jobs')).toContain('History pages');
});

test('the narrow-screen row of a job carries its outcome, duration and estimated cost', () => {
    const ran = { ...job(4, 'timed-job', 'success'), startedAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-01T10:01:05Z', runnerId: 9 };
    const launch = {
        id: 'r',
        jobId: 4,
        profile: 'standard-1',
        launchedAt: '2026-12-01T10:00:00Z',
        claimedAt: '2026-12-01T10:00:05Z',
        stoppedAt: '2026-12-01T10:30:00Z',
        stopReason: 'completed',
    };
    const shown = historyRows({ ...snapshot, jobs: [ran], launches: [launch] } as unknown as Snapshot, { days: 7, view: 'jobs' });
    const markup = renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <History days={7} view="jobs" onViewChange={() => {}} rows={shown} outcome={undefined} onOutcome={() => {}} />
            </TooltipProvider>
        </RouterContextProvider>
    );
    const compact = markup.match(/<span class="[^"]*sm:hidden">(.*?)<\/td>/s)![1].replace(/<[^>]+>/g, ' ');
    expect(compact).toContain('Succeeded');
    expect(compact).toContain('1m 5s');
    expect(compact).toMatch(/\$0\.0\d/);
});
