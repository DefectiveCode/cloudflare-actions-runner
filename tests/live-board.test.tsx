import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../app/components/ui/tooltip';
import { finishedLingerMs, type Snapshot } from '../app/lib/activity';

const completedAt = Date.parse('2026-12-02T20:24:43Z');
const iso = (time: number) => new Date(time).toISOString();
let now = iso(completedAt);

mock.module('~/lib/live', () => ({ useNow: () => now }));

const { LiveBoard } = await import('../app/components/dashboard/live-board');

const job = (id: number, name: string, changes: object) => ({
    id,
    repoId: 5,
    runId: id,
    attempt: 1,
    name,
    repository: 'owner/repository',
    branch: 'main',
    conclusion: null,
    createdAt: iso(completedAt - 150_000),
    startedAt: iso(completedAt - 139_000),
    completedAt: null,
    runnerId: id,
    profile: 'standard-2',
    label: 'label',
    headSha: 'abcdef0123',
    workflowName: 'CI',
    steps: [],
    ...changes,
});

const snapshot = {
    snapshotAt: iso(completedAt),
    limits: { concurrent: 5, lifetime: 60 },
    runs: { 'owner/repository/1/1': {}, 'owner/repository/2/1': {} },
    jobs: [
        job(1, 'finished-job', { status: 'completed', conclusion: 'success', completedAt: iso(completedAt) }),
        job(2, 'running-job', { status: 'in_progress' }),
    ],
    launches: [
        {
            id: 'live',
            jobId: 2,
            repository: 'owner/repository',
            launchedAt: iso(completedAt - 145_000),
            claimedAt: iso(completedAt - 139_000),
            stoppedAt: null,
            stopReason: null,
        },
    ],
    liveRunners: [{ launchId: 'live', label: 'label', state: 'running' }],
    stalled: [],
} as unknown as Snapshot;

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = (at: number) => {
    now = iso(at);
    return renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <LiveBoard snapshot={snapshot} />
            </TooltipProvider>
        </RouterContextProvider>
    );
};

test('a finished row leaves once the ticking clock passes the linger, with the same snapshot', () => {
    expect(render(completedAt + finishedLingerMs - 1)).toContain('finished-job');
    const expired = render(completedAt + finishedLingerMs);
    expect(expired).not.toContain('finished-job');
    expect(expired).toContain('running-job');
});

test('running dots keep a solid success dot and add a motion-safe ping', () => {
    const markup = render(completedAt);
    expect(markup).toMatch(/class="[^"]*motion-safe:animate-ping[^"]*bg-success[^"]*"|class="[^"]*bg-success[^"]*motion-safe:animate-ping[^"]*"/);
    expect(markup).toContain('class="relative size-full rounded-full bg-success"');
});

test('a run card links to its job graph and keeps the GitHub run as an external link', () => {
    const markup = render(completedAt);
    expect(markup).toContain('href="/runs/5/2"');
    expect(markup).toContain('href="https://github.com/owner/repository/actions/runs/2/attempts/1"');
});

test('the card has one primary link covering it, each job row is its own link to that job, and nothing nests', () => {
    const markup = render(completedAt);
    expect(markup.match(/ data-primary="/g)).toHaveLength(2);
    expect(markup).toMatch(/<a [^>]*data-primary[^>]*after:inset-0[^>]*href="\/runs\/5\/2"|<a [^>]*after:inset-0[^>]*href="\/runs\/5\/2"/);
    expect(markup).toContain('href="/runs/5/2?job=2"');
    expect(markup).toContain('href="/runs/5/1?job=1"');
    expect(markup).not.toContain('aria-haspopup="dialog"');
    expect(markup).not.toMatch(/<(a|button)\b(?:(?!<\/\1>).)*<(a|button)\b/);
});
