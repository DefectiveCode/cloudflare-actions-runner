import { defaultBoardQuery, type Board, type BoardCard, type BoardRow, type PullRequest, type Snapshot } from '../activity';
import { releaseLimits } from '../limits';
import { finishedRow, longJob, pullRequest, queuedRow, runningRow, usual } from './jobs';
import { longBranch, longTitle, unbroken } from './names';

export const boardLimits: Snapshot['limits'] = { ...releaseLimits, concurrent: 5, spendingCap: 25 };

const card = (key: string, rows: readonly BoardRow[], pull: PullRequest | null = pullRequest): BoardCard => ({
    key,
    rows,
    pullRequest: pull ?? undefined,
});

export function board(cards: readonly BoardCard[], changes: Partial<Board> = {}): Board {
    const rows = cards.flatMap((own) => own.rows);
    return {
        cards,
        page: 1,
        pages: 1,
        total: cards.length,
        running: rows.filter(({ state }) => state === 'running').length,
        pending: rows.filter(({ state }) => state !== 'running' && state !== 'finished').length,
        idle: 0,
        ...changes,
    };
}

const titled = (number: number, title: string) => ({ number, title });

export const boardStates = [
    card(
        'queued',
        [queuedRow('waiting', { name: 'pending: waiting' }), queuedRow('starting', { name: 'starting' })],
        titled(1, 'Pending and starting')
    ),
    card(
        'running',
        [
            runningRow(240, usual(600), { name: 'running, 40% of usual' }),
            runningRow(590, usual(600), { name: 'running, nearly usual' }),
            runningRow(1440, usual(1200), { name: 'over usual 1.2×' }),
            runningRow(900, usual(300), { name: 'over usual 3×' }),
        ],
        titled(2, 'Running against the estimate')
    ),
    card(
        'learning',
        [
            runningRow(75, usual(null, 0), { name: 'learning, no samples' }),
            runningRow(130, usual(null, 2), { name: 'learning, 2 samples' }),
            runningRow(55, undefined, { name: 'no estimate at all' }),
            runningRow(3200, usual(600), { name: 'near lifetime limit' }),
        ],
        titled(3, 'Learning and lifetime warning')
    ),
    card(
        'finished',
        [
            finishedRow('success', 'completed', { name: 'finished, lingering' }),
            finishedRow('failure', 'completed', { name: 'failed' }),
            finishedRow('failure', 'lost', { name: 'runner problem' }),
            finishedRow('cancelled', 'completed', { name: 'canceled' }),
        ],
        titled(4, 'Finished rows (pinned here; they leave after 30s)')
    ),
    card('blocked', [queuedRow('blocked', { name: 'blocked fork' })], titled(5, 'From a forked pull request')),
    card('capped', [queuedRow('capped', { name: 'spending cap reached' })], titled(6, 'Over the cap')),
    card(
        'claim',
        [queuedRow('dropped', { name: 'never claimed, retries used up' }), queuedRow('paused', { name: 'never claimed, label paused' })],
        titled(7, 'Never claimed')
    ),
];

export const boardByJob = boardStates.flatMap(({ key, rows, pullRequest }) => rows.map((row) => card(`${key}-${row.job.id}`, [row], pullRequest)));

const matrix = (count: number) =>
    Array.from({ length: count }, (_, index) =>
        index % 3 === 2
            ? finishedRow('failure', 'completed', { name: `shard ${index + 1}` })
            : runningRow(60 + index * 20, usual(600), { name: `shard ${index + 1}`, workflowName: index % 2 ? 'Release' : 'CI' })
    );

export const boardLong = [
    card(
        'long',
        [runningRow(190, usual(300), longJob()), queuedRow('paused', longJob()), finishedRow('failure', 'lost', longJob())],
        titled(123456, longTitle)
    ),
    card('unbroken', [runningRow(5, usual(60), { name: unbroken, branch: unbroken, workflowName: unbroken })], titled(7, unbroken)),
    card('many', matrix(24), titled(99, 'Twenty-four jobs in one pull request')),
    card('branch', [queuedRow('waiting', { branch: longBranch, name: 'no pull request' })], null),
];

export const boardPaged = board(
    Array.from({ length: 12 }, (_, index) =>
        card(`page-${index}`, [runningRow(30 + index, usual(200), { name: `job ${index + 1}` })], titled(index + 1, `Change ${index + 1}`))
    ),
    { page: 2, pages: 9, total: 104, running: 5, pending: 99, idle: 3 }
);

export const boardQuery = defaultBoardQuery;
