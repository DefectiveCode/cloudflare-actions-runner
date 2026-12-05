import { useState, type ReactNode } from 'react';
import { EstimateBar } from '~/components/dashboard/estimate-bar';
import { LiveBoard } from '~/components/dashboard/live-board';
import { Specimen } from '~/components/playground/kit';
import type { Board, BoardQuery } from '~/lib/activity';
import { progressOf, progressText, type Estimate } from '~/lib/estimate';
import { board, boardByJob, boardLimits, boardLong, boardPaged, boardQuery, boardStates } from '~/lib/playground/board';
import { usual } from '~/lib/playground/jobs';
import { iso } from '~/lib/playground/names';

function BoardDemo({ title, shown, query: opening = boardQuery, limits = boardLimits }: BoardDemoProps): ReactNode {
    const [query, setQuery] = useState<BoardQuery>(opening);
    const [snapshotAt] = useState(() => iso());
    return (
        <Specimen title={title}>
            <LiveBoard board={shown} query={query} snapshotAt={snapshotAt} limits={limits} onQuery={setQuery} />
        </Specimen>
    );
}

type BoardDemoProps = { title: string; shown: Board; query?: BoardQuery; limits?: typeof boardLimits };

export function BoardSection(): ReactNode {
    const [states] = useState(() => board(boardStates, { idle: 2 }));
    const [jobs] = useState(() => board(boardByJob, { idle: 2 }));
    return (
        <>
            <p className="text-muted-foreground text-xs">
                The toggles and pager move, but the cards stay as fixtures. Running times tick from when this page loaded. Scroll the board sideways
                to see every card.
            </p>
            <BoardDemo title="Every state, grouped by pull request" shown={states} />
            <BoardDemo title="Every state, grouped by job" shown={jobs} query={{ ...boardQuery, group: 'job' }} />
            <BoardDemo title="Long names, unbroken text and many jobs" shown={board(boardLong)} />
            <BoardDemo
                title="Many pages, huge counts"
                shown={boardPaged}
                query={{ ...boardQuery, page: 2 }}
                limits={{ ...boardLimits, concurrent: 10_000 }}
            />
            <BoardDemo title="Empty: all" shown={board([])} />
            <BoardDemo title="Empty: running" shown={board([])} query={{ ...boardQuery, show: 'running' }} />
            <BoardDemo title="Empty: pending" shown={board([])} query={{ ...boardQuery, show: 'pending' }} />
        </>
    );
}

const bars: readonly (readonly [string, number, Estimate])[] = [
    ['Just started', 0, usual(600)],
    ['Halfway', 300, usual(600)],
    ['Held at the 95% cap', 590, usual(600)],
    ['Exactly at usual', 600, usual(600)],
    ['Over usual, 1.2×', 720, usual(600)],
    ['Over usual, 3×', 1800, usual(600)],
    ['Learning, no samples', 20, usual(null, 0)],
    ['Learning, two samples', 20, usual(null, 2)],
    ['Huge: days left', 5, usual(900_000)],
];

export function EstimateSection(): ReactNode {
    return (
        <div className="bg-card grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
            {bars.map(([title, elapsed, estimate]) => {
                const progress = progressOf(elapsed, estimate);
                return (
                    <Specimen key={title} title={title} note={progressText(progress)}>
                        <EstimateBar progress={progress} />
                    </Specimen>
                );
            })}
        </div>
    );
}
