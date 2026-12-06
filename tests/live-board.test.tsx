import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../app/components/ui/tooltip';
import { boardPage, boardPageSize, defaultBoardQuery, finishedLingerMs, type Snapshot } from '../app/lib/activity';

const completedAt = Date.parse('2026-12-02T20:24:43Z');
const iso = (time: number) => new Date(time).toISOString();
let now = iso(completedAt);

let admin = false;

mock.module('~/lib/live', () => ({ useNow: () => now }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => admin }));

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
    blocked: [],
} as unknown as Snapshot;

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = (at: number) => {
    now = iso(at);
    return renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <LiveBoard
                    board={boardPage(snapshot, iso(completedAt), defaultBoardQuery)}
                    query={defaultBoardQuery}
                    snapshotAt={snapshot.snapshotAt}
                    limits={snapshot.limits}
                    onQuery={() => {}}
                />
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
    expect(markup.match(/ data-primary="/g)).toHaveLength(1);
    expect(markup).toMatch(/<a [^>]*data-primary[^>]*after:inset-0[^>]*href="\/runs\/5\/2"|<a [^>]*after:inset-0[^>]*href="\/runs\/5\/2"/);
    expect(markup).toContain('href="/runs/5/2?job=2"');
    expect(markup).toContain('href="/runs/5/1?job=1"');
    expect(markup).not.toContain('aria-haspopup="dialog"');
    expect(markup).not.toMatch(/<(a|button)\b(?:(?!<\/\1>).)*<(a|button)\b/);
});

test('the board is paged by card, each page keeps whole groups, and the counts cover every page', () => {
    const queued = Array.from({ length: 30 }, (_, index) =>
        job(100 + index, `queued-${index}`, { runId: 100 + Math.floor(index / 2), status: 'queued', startedAt: null, runnerId: null })
    );
    const many = {
        ...snapshot,
        jobs: queued,
        launches: [],
        liveRunners: [],
        runs: Object.fromEntries(
            queued.map((entry) => [`owner/repository/${entry.runId}/1`, { pullRequest: { number: entry.runId, title: 'Change' } }])
        ),
    } as unknown as Snapshot;
    const first = boardPage(many, iso(completedAt), defaultBoardQuery);
    const second = boardPage(many, iso(completedAt), { ...defaultBoardQuery, page: 2 });
    expect([first.total, first.pages, first.cards.length, second.cards.length]).toEqual([15, 2, boardPageSize, 3]);
    expect([first.pending, second.pending, first.running]).toEqual([30, 30, 0]);
    expect(new Set([...first.cards, ...second.cards].map(({ key }) => key)).size).toBe(15);
    expect(first.cards.every(({ rows }) => rows.length === 2)).toBe(true);
    expect(boardPage(many, iso(completedAt), { ...defaultBoardQuery, page: 9 }).page).toBe(2);
});

test('cards group by pull request or branch, split by job, and filter on the server while counts stay', () => {
    const rows = [
        job(1, 'unit', { runId: 1, status: 'in_progress' }),
        job(2, 'lint', { runId: 2, status: 'queued', startedAt: null, runnerId: null }),
        job(3, 'docs', { runId: 3, status: 'queued', startedAt: null, runnerId: null, branch: 'docs' }),
    ];
    const grouped = {
        ...snapshot,
        jobs: rows,
        launches: [{ ...snapshot.launches[0], jobId: 1 }],
        runs: {
            'owner/repository/1/1': { pullRequest: { number: 7, title: 'Seven' } },
            'owner/repository/2/1': { pullRequest: { number: 7, title: 'Seven' } },
            'owner/repository/3/1': {},
        },
    } as unknown as Snapshot;
    const page = (changes: object) => boardPage(grouped, iso(completedAt), { ...defaultBoardQuery, ...changes });
    const shape = (changes: object) => page(changes).cards.map((card) => [card.key, card.rows.map(({ job: row }) => row.id)]);
    expect(shape({})).toEqual([
        ['owner/repository#7', [1, 2]],
        ['owner/repository:docs', [3]],
    ]);
    expect(shape({ group: 'job' }).map(([key]) => key)).toEqual(['job:1', 'job:3', 'job:2']);
    expect(shape({ show: 'running' })).toEqual([['owner/repository#7', [1]]]);
    expect(shape({ show: 'pending', group: 'job' }).map(([key]) => key)).toEqual(['job:3', 'job:2']);
    expect([page({ show: 'running' }).running, page({ show: 'running' }).pending]).toEqual([1, 2]);
});

test('a running row shows its estimate bar outside the link, and warns near the lifetime limit', () => {
    const withEstimate = (expectedSeconds: number | null, lifetime = 60) => {
        now = iso(completedAt);
        const data = { ...snapshot, limits: { concurrent: 5, lifetime }, estimates: { 2: { expectedSeconds, samples: 1 } } } as unknown as Snapshot;
        return renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <LiveBoard
                        board={boardPage(data, iso(completedAt), defaultBoardQuery)}
                        query={defaultBoardQuery}
                        snapshotAt={data.snapshotAt}
                        limits={data.limits}
                        onQuery={() => {}}
                    />
                </TooltipProvider>
            </RouterContextProvider>
        );
    };
    expect(withEstimate(300)).toContain('data-progress="running"');
    expect(withEstimate(100)).toContain('data-progress="over"');
    expect(withEstimate(100)).toContain('39s over usual');
    expect(withEstimate(null)).toContain('(1 so far)');
    expect(withEstimate(300)).not.toContain('runner lifetime used');
    expect(withEstimate(300, 3)).toContain('81% of the 3 min runner lifetime used');
    expect(withEstimate(null)).not.toMatch(/<a\b(?:(?!<\/a>).)*<button/);
});

test('a blocked fork links an admin to the fork setting', () => {
    const forked = {
        ...snapshot,
        jobs: [job(3, 'forked-job', { status: 'queued', startedAt: null, runnerId: null })],
        launches: [],
        liveRunners: [],
        blocked: [3],
        runs: { 'owner/repository/3/1': {} },
    } as unknown as Snapshot;
    const markup = () =>
        renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <LiveBoard
                        board={boardPage(forked, iso(completedAt), defaultBoardQuery)}
                        query={defaultBoardQuery}
                        snapshotAt={forked.snapshotAt}
                        limits={forked.limits}
                        onQuery={() => {}}
                    />
                </TooltipProvider>
            </RouterContextProvider>
        );
    expect(markup()).toContain('Blocked: forked pull request');
    expect(markup()).not.toContain('/settings/limits');
    admin = true;
    expect(markup()).toMatch(/<a [^>]*href="\/settings\/limits#limit-forks"[^>]*>Change in runner limits<\/a>/);
    admin = false;
});

test('one pair of scroll arrows sits with the toggles at every width', () => {
    const markup = render(completedAt);
    const arrows = markup.match(/<div class="([^"]*)"><button[^>]*aria-label="Scroll board left"/)!;
    expect(arrows[1]).not.toContain('hidden');
    expect(markup.match(/aria-label="Scroll board (left|right)"/g)).toHaveLength(2);
    expect(markup).toContain('<span class="sm:hidden">PR</span>');
});

test('a card grows with its jobs up to the cap, then scrolls its job list', () => {
    const many = {
        ...snapshot,
        jobs: Array.from({ length: 9 }, (_, index) =>
            job(200 + index, `shard-${index}`, { runId: 200, status: 'queued', startedAt: null, runnerId: null })
        ),
        launches: [],
        liveRunners: [],
        runs: { 'owner/repository/200/1': {} },
    } as unknown as Snapshot;
    const markup = (group: 'pr' | 'job') =>
        renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <LiveBoard
                        board={boardPage(many, iso(completedAt), { ...defaultBoardQuery, group })}
                        query={{ ...defaultBoardQuery, group }}
                        snapshotAt={many.snapshotAt}
                        limits={many.limits}
                        onQuery={() => {}}
                    />
                </TooltipProvider>
            </RouterContextProvider>
        );
    const card = (html: string) => html.match(/<li[^>]*class="([^"]*snap-start[^"]*)"/)![1].split(' ');
    expect(card(markup('pr'))).toContain('max-h-[26rem]');
    expect(card(markup('job'))).toContain('max-h-48');
    for (const group of ['pr', 'job'] as const) expect(card(markup(group)).filter((name) => /^h-/.test(name))).toEqual([]);
    expect(markup('pr')).toMatch(/<ul[^>]*class="[^"]*min-h-0[^"]*overflow-y-auto/);
    for (let index = 0; index < 9; index++) expect(markup('pr')).toContain(`shard-${index}`);
});

test('a card names its job list for keyboard scrolling and counts its failures outside it', () => {
    const rows = (conclusions: string[]) =>
        ({
            ...snapshot,
            jobs: conclusions.map((conclusion, index) =>
                job(300 + index, `leg-${index}`, { runId: 300, status: 'completed', conclusion, completedAt: iso(completedAt) })
            ),
            launches: [],
            liveRunners: [],
            runs: { 'owner/repository/300/1': { pullRequest: { number: 3, title: 'Matrix change' } } },
        }) as unknown as Snapshot;
    const markup = (conclusions: string[]) => {
        now = iso(completedAt);
        const data = rows(conclusions);
        return renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <LiveBoard
                        board={boardPage(data, iso(completedAt), defaultBoardQuery)}
                        query={defaultBoardQuery}
                        snapshotAt={data.snapshotAt}
                        limits={data.limits}
                        onQuery={() => {}}
                    />
                </TooltipProvider>
            </RouterContextProvider>
        );
    };
    const failing = markup(['success', 'failure', 'failure', 'success', 'failure']);
    const list = failing.match(/<ul[^>]*aria-label="Jobs in Matrix change"[^>]*>/)![0];
    expect(list).toContain('tabindex="0"');
    expect(list).toContain('overflow-y-auto');
    expect(list).toContain('focus-visible:-outline-offset-2');
    expect(failing.slice(0, failing.indexOf(list))).toContain('>3 failed<');
    expect(markup(['success', 'success'])).not.toMatch(/\d+ failed/);
});
