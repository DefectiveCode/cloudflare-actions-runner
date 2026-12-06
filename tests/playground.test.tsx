import { expect, test } from 'bun:test';

test.each(['playground', 'playground-clicks', 'limits-saved', 'live-board', 'toast-revert'])(
    '%s passes in its own process, away from other files’ module mocks',
    async (name) => {
        const run = Bun.spawn([process.execPath, 'test', `./tests/${name}.isolated.tsx`], { stdout: 'ignore', stderr: 'pipe' });
        const output = await new Response(run.stderr).text();
        expect(await run.exited, output.slice(-4000)).toBe(0);
    },
    900_000
);
