import { afterEach, expect, spyOn, test } from 'bun:test';
import { runnerVersion } from '../app/lib/cloudflare';
import { runnerSupport } from '../app/lib/runner-version';
import { disconnected } from '../app/server/github';

let fetched: ReturnType<typeof spyOn> | undefined;

afterEach(() => fetched?.mockRestore());

const release = (tag: string, day: number) => ({
    tag_name: tag,
    published_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
    assets: [{ name: `actions-runner-linux-x64-${tag.slice(1)}.tar.gz`, digest: `sha256:digest-of-${tag}` }],
});

test('releases are read page by page back to the installed version, so the first successor keeps setting the deadline', async () => {
    const newer = Array.from({ length: 100 }, (_, index) => release(`v900.${100 - index}.0`, 200 - index));
    const pages = [newer, [release('v900.0.0', 40), release(`v${runnerVersion}`, 10), release('v1.0.0', 1)]];
    const requested: string[] = [];
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string) => {
        requested.push(new URL(input).searchParams.get('page') ?? '1');
        const response = Response.json(pages[requested.length - 1] ?? []);
        return Object.defineProperty(response, 'url', { value: input });
    }) as typeof fetch);

    const releases = await disconnected.runnerReleases();

    expect(requested).toEqual(['1', '2']);
    expect(releases[0].sha256).toBe('digest-of-v900.100.0');
    expect(runnerSupport(runnerVersion, releases, '2026-02-01T00:00:00Z')!.deadline).toBe(new Date(Date.UTC(2026, 0, 40 + 63)).toISOString());
});
