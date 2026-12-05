import { expect, test } from 'bun:test';

test('the components playground passes in its own process, away from other files’ module mocks', async () => {
    const run = Bun.spawn([process.execPath, 'test', './tests/playground.isolated.tsx'], { stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(run.stderr).text();
    expect(await run.exited, output).toBe(0);
});
