import { afterEach, expect, spyOn, test } from 'bun:test';
import { failingGroup, parseLog } from '../app/lib/log';
import { readJobLog } from '../app/server/actions';
import { connectGitHub } from '../app/server/github';
import { fakeGitHub, privateKey } from './github-api';
import { repository } from './payloads';

const log = [
    '﻿2026-12-02T20:46:13.3525980Z Current runner version',
    '2026-12-02T20:46:13.3601684Z ##[group]GITHUB_TOKEN Permissions',
    '2026-12-02T20:46:13.3602000Z Contents: read',
    '2026-12-02T20:46:13.3654208Z ##[endgroup]',
    '2026-12-02T20:46:14.8607204Z ##[group]Run exit 1',
    '2026-12-02T20:46:14.8608000Z \u001b[36;1mexit 1\u001b[0m',
    '2026-12-02T20:46:14.9547347Z ##[endgroup]',
    '2026-12-02T20:46:15.0000000Z lint failed',
    '2026-12-02T20:46:15.1000000Z ##[error]Process completed with exit code 1.',
    '2026-12-02T20:46:15.2000000Z ##[group]Post job',
    '2026-12-02T20:46:15.3000000Z ##[endgroup]',
    '',
].join('\r\n');

let fetched: ReturnType<typeof spyOn> | undefined;

afterEach(() => fetched?.mockRestore());

test('a log keeps its groups, timestamps and markers, and a failure points at the step group before it', () => {
    const entries = parseLog(log);
    expect(entries.map((entry) => ('lines' in entry ? [entry.title, entry.lines.length] : entry.text))).toEqual([
        'Current runner version',
        ['GITHUB_TOKEN Permissions', 1],
        ['Run exit 1', 1],
        'lint failed',
        'Process completed with exit code 1.',
        ['Post job', 0],
    ]);
    expect(entries[0]).toEqual({ time: '2026-12-02T20:46:13.3525980Z', text: 'Current runner version', level: null });
    expect(entries[4]).toMatchObject({ level: 'error' });
    expect(failingGroup(entries)?.title).toBe('Run exit 1');
    expect(failingGroup(parseLog('no failure here'))).toBeUndefined();
});

async function read(status: number) {
    const fake = fakeGitHub();
    const calls: [string, string | null][] = [];
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init?: RequestInit) => {
        const request = new Request(input, init);
        calls.push([input, request.headers.get('Authorization')]);
        const response = input.endsWith('/actions/jobs/11/logs')
            ? status === 302
                ? new Response(null, { status, headers: { location: 'https://logs.example/signed' } })
                : Response.json({ message: 'Not Found' }, { status })
            : input.startsWith('https://logs.example/')
              ? new Response(log)
              : await fake.handle(request);
        return Object.defineProperty(response, 'url', { value: input });
    }) as typeof fetch);
    const client = await connectGitHub({ appId: 7, privateKey: privateKey('pkcs8'), installationId: 99 }).octokit();
    return { calls, text: readJobLog(client, repository.full_name, 11) };
}

test('the log is fetched from the signed address GitHub redirects to, without our token', async () => {
    const { calls, text } = await read(302);
    expect(await text).toContain('Current runner version');
    expect(calls.at(-1)).toEqual(['https://logs.example/signed', null]);
});

test('a log GitHub no longer has reads as missing', async () => {
    const { text } = await read(404);
    expect(await text.catch((error: Error) => error.message)).toBe('GitHub has no log for this job.');
});
