import { expect, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { History } from '../app/components/dashboard/history';
import { TooltipProvider } from '../app/components/ui/tooltip';
import type { Records } from '../app/lib/activity';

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

test('a finished job in history links to its run beside the dialog trigger, not inside it', () => {
    const markup = renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <History
                    records={{ jobs: [job], launches: [] } as unknown as Records}
                    runs={{ 'owner/repository/7/1': {} }}
                    snapshotAt="2026-12-02T10:00:00Z"
                    filter={null}
                    onClearFilter={() => {}}
                />
            </TooltipProvider>
        </RouterContextProvider>
    );
    expect(markup).toContain('href="/runs/5/7"');
    expect(markup).toMatch(/aria-haspopup="dialog"(?:(?!<\/button>).)*<\/button><a [^>]*href="\/runs\/5\/7"/);
});
