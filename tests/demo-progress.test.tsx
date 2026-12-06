import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));

const { DemoProgress } = await import('../app/components/dashboard/demo-progress');
const { Fixtures } = await import('../app/components/playground/kit');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { liveKeys } = await import('../app/lib/live/keys');
const { graphJob, panelJobs, runGraph } = await import('../app/lib/playground/run');

const run = { state: 'started', repoId: 1, runId: 900, url: 'https://github.com/acme/widgets/actions/runs/900' } as const;

const render = (graph?: ReturnType<typeof runGraph>) =>
    renderToStaticMarkup(
        <TooltipProvider>
            <Fixtures answers={[[liveKeys.runGraphFor(1, 900), graph]]}>
                <DemoProgress run={run} onAgain={() => {}} />
            </Fixtures>
        </TooltipProvider>
    );

test('the demo shows its progress in place, without a router to navigate with, and links to the run page and GitHub in new tabs', () => {
    const markup = render(runGraph({ status: 'in_progress', conclusion: null }, { unplaced: [panelJobs.running, panelJobs.queued] }));
    expect(markup).toContain('Demo running');
    expect(markup).toContain('aria-label="Demo jobs"');
    expect(markup).toContain('data-progress="running"');
    expect(markup).toMatch(/<a href="\/runs\/1\/900" target="_blank" rel="noopener noreferrer"/);
    expect(markup).toMatch(/<a href="https:\/\/github.com\/acme\/widgets\/actions\/runs\/900" target="_blank"/);
    expect(markup).not.toContain('Run it again');
});

test('a finished demo says whether it succeeded and offers to run again', () => {
    const succeeded = render(runGraph({}, { unplaced: [graphJob(1), graphJob(2)] }));
    expect(succeeded).toContain('Demo succeeded');
    expect(succeeded).toContain('runners work end to end');
    expect(succeeded).toContain('Run it again');
    const failed = render(runGraph({ conclusion: 'failure' }, { unplaced: [graphJob(1, { conclusion: 'failure' })] }));
    expect(failed).toContain('Demo failed');
    expect(failed).toContain('did not succeed');
});

test('until GitHub reports a job, the step says it is waiting', () => {
    expect(render()).toContain('Waiting for GitHub to report its first job');
});
