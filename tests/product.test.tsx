import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { version } from '../package.json';
import { UpdateBanner } from '../app/components/dashboard/update-banner';
import { githubSlug, productRepository, productUpdate } from '../app/lib/product';
import { disconnected } from '../app/server/github';
import type { TestCoordinator } from './fixture';
import { bundle, coordinator, start } from './runtime';

let fetched: ReturnType<typeof spyOn> | undefined;

afterEach(() => fetched?.mockRestore());

const answer = (status: number, body: object) =>
    (fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: string) =>
        Object.defineProperty(Response.json(body, { status }), 'url', { value: input })) as typeof fetch));

const release = (tag: string) => ({ version: tag, url: `https://github.com/${productRepository}/releases/tag/v${tag}` });

test('the latest release is read from the source repository, and a hidden or empty one is quietly no release', async () => {
    answer(200, { tag_name: 'v9.1.0', html_url: release('9.1.0').url });
    expect(await disconnected.productRelease()).toEqual(release('9.1.0'));
    expect(String(fetched!.mock.calls[0][0])).toBe(`https://api.github.com/repos/${productRepository}/releases/latest`);
    fetched!.mockRestore();

    answer(404, { message: 'Not Found' });
    expect(await disconnected.productRelease()).toBeNull();
});

test('only a newer release is an update, and the banner links the notes and the installation repository when known', () => {
    expect(productUpdate(null, 'acme/runners')).toBeNull();
    expect(productUpdate(release(version), 'acme/runners')).toBeNull();
    expect(productUpdate(release('0.9.0'), 'acme/runners')).toBeNull();
    expect(productUpdate(release('10.0.0'), productRepository)!.repository).toBeNull();

    const update = productUpdate(release('10.0.0'), githubSlug('https://x-access-token:secret@github.com/acme/runners.git\n'))!;
    expect(update).toEqual({ current: version, latest: '10.0.0', url: release('10.0.0').url, repository: 'acme/runners' });
    const markup = renderToStaticMarkup(<UpdateBanner {...update} />);
    expect(markup).toContain(`href="${update.url}"`);
    expect(markup).toContain('href="https://github.com/acme/runners"');
    expect(markup).toContain('Sync fork');
    expect(markup).not.toContain('secret');
});

test('the Coordinator offers an upgrade only for a release newer than this installation', async () => {
    const runtime = start(await bundle('tests/fixture.ts'), { durableObjects: { CONTROLLER: { className: 'TestCoordinator', useSQLite: true } } });
    const owner = (await coordinator(runtime)) as unknown as TestCoordinator;
    expect(await owner.upgradeFor(null)).toBeNull();
    expect(await owner.upgradeFor(release(version))).toBeNull();
    expect(await owner.upgradeFor(release('10.0.0'))).toEqual(release('10.0.0'));
    await runtime.dispose();
});
