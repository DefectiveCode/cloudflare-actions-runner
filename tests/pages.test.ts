import { expect, test } from 'bun:test';
import { matchingPages, pages } from '../app/lib/pages';

const found = (query: string, admin = true) => matchingPages(query, admin).map(({ to }) => to);

test('a page is found by its title or keywords, best match first', () => {
    expect(found('limits')[0]).toBe('/settings/limits');
    expect(found('runner')).toEqual(['/settings/limits']);
    expect(found('settings')).toEqual(['/settings', '/settings/limits', '/settings/installation']);
    expect(found(' Dashboard ')).toEqual(['/']);
    expect(found('spending cap')).toEqual(['/settings/limits']);
});

test('job search terms do not pull pages in', () => {
    for (const query of ['', '  ', 'main', 'ci', 'f83a356', '#42', 'feat/runner-live']) expect([query, found(query)]).toEqual([query, []]);
});

test('a viewer never gets an admin page', () => {
    for (const { title, keywords } of Object.values(pages)) {
        for (const query of [title, ...keywords]) expect(matchingPages(query, false).filter(({ admin }) => admin)).toEqual([]);
    }
    expect(found('settings', false)).toEqual(['/settings']);
    expect(found('limits', false)).toEqual([]);
});

test('every page route without a parameter is listed', async () => {
    const routes = await Array.fromAsync(new Bun.Glob('**/*.tsx').scan('app/routes'));
    const paths = routes
        .filter((file) => !/__root|sign-in|\$|playground|^_owner\.tsx$/.test(file))
        .map(
            (file) =>
                `/${file
                    .replace(/^_owner\//, '')
                    .replace(/\.tsx$/, '')
                    .replace(/(^|\/)index$/, '')}`
        );
    expect(
        Object.values(pages)
            .map(({ to }) => to as string)
            .sort()
    ).toEqual(paths.sort());
});
