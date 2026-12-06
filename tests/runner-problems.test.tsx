import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));

const { RunnerProblems } = await import('../app/components/dashboard/runner-problems');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { problemRecords } = await import('../app/lib/playground/jobs');

const render = (records: ReturnType<typeof problemRecords>) =>
    renderToStaticMarkup(
        <TooltipProvider>
            <RunnerProblems records={records} jobs={records.jobs} snapshotAt={new Date().toISOString()} />
        </TooltipProvider>
    );

test('each reason with launches opens the runner problem dialog from its tile, and the per-launch list is gone', () => {
    const markup = render(problemRecords());
    expect(markup).not.toContain('Runner problem list');
    expect(markup).not.toContain('No runner problems in this period');
    expect(markup.match(/<button type="button"[^>]*aria-haspopup="dialog"/g)).toHaveLength(5);
    for (const label of ['Failed to start', 'Never claimed', 'Hit time limit', 'Runner lost']) expect(markup).toContain(label);
});

test('a reason without launches is a plain tile, and the card links to the troubleshooting docs', () => {
    const markup = render({ jobs: [], launches: [] });
    expect(markup).not.toContain('aria-haspopup="dialog"');
    expect(markup).toContain('href="https://defectivecode.com/docs/runners/troubleshooting"');
    expect(markup).toContain('How to fix runner problems');
});
