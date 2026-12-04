import { expect, mock, test } from 'bun:test';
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

const render = (at: number) => {
    now = iso(at);
    return renderToStaticMarkup(
        <TooltipProvider>
            <LiveBoard snapshot={snapshot} />
        </TooltipProvider>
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
