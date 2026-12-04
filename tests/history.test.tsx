import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { branchUrl } from '../app/lib/jobs';
import { TooltipProvider } from '../app/components/ui/tooltip';
import type { Change, Records } from '../app/lib/activity';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => false }));

const { History } = await import('../app/components/dashboard/history');

const job = {
    id: 1,
    repoId: 5,
    runId: 7,
    attempt: 1,
    name: 'finished-job',
    repository: 'owner/repository',
    branch: 'main',
    htmlUrl: 'https://github.com/owner/repository/actions/runs/7/job/1',
    status: 'completed',
    conclusion: 'success',
    createdAt: '2026-12-01T10:00:00Z',
    startedAt: null,
    completedAt: '2026-12-01T10:01:00Z',
    runnerId: null,
    headSha: 'abcdef0123',
    label: 'label',
    profile: 'standard-1',
    steps: [],
};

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

const render = (view: 'pulls' | 'jobs', selected: string[] = []) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <History
                    view={view}
                    onViewChange={() => {}}
                    changes={[change]}
                    records={{ jobs: [job], launches: [] } as unknown as Records}
                    runs={{ 'owner/repository/7/1': {} }}
                    snapshotAt="2026-12-02T10:00:00Z"
                    filter={null}
                    selected={selected}
                    onSelectOutcomes={() => {}}
                    onClearFilter={() => {}}
                />
            </TooltipProvider>
        </RouterContextProvider>
    );

test('a job row opens its run with that job selected', () => {
    const markup = render('jobs');
    expect(markup).toContain('href="/runs/5/7?job=1"');
    expect(markup).not.toContain('Add rate limiter');
});

test('a pull request row opens the run chosen for it and shows its outcome', () => {
    const markup = render('pulls');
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
        const markup = render(view);
        expect(markup.match(/ data-primary="/g)).toHaveLength(1);
        expect(markup).toContain('after:inset-0');
        expect(markup).toContain('[clip-path:inset(0)]');
        expect(markup).not.toContain('Latest run<');
    }
});

test('outcomes are a multi-select button group per view, none selected shows all', () => {
    expect(render('pulls')).toContain('Add rate limiter');
    expect(render('pulls', ['Succeeded', 'Running'])).not.toContain('Add rate limiter');
    expect(render('pulls', ['Failed', 'Running'])).toContain('Add rate limiter');
    expect(render('pulls', ['Job failed'])).toContain('Add rate limiter');
    expect(render('jobs', ['Succeeded'])).toContain('finished-job');
    expect(render('jobs', ['Canceled'])).not.toContain('finished-job');
    expect(render('pulls', ['Failed'])).toContain('aria-pressed="true"');
    expect(render('pulls')).not.toContain('All outcomes');
});
