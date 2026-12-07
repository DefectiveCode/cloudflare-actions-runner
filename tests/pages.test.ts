import { expect, test } from 'bun:test';
import { matchingPages, pages } from '../app/lib/pages';

const redirected = ['/team', '/health'];

const found = (query: string, admin = true) => matchingPages(query, admin).map(({ to }) => to);

const firstPage: [string, string][] = [
    ['dashboard', '/'],
    ['home', '/'],
    ['overview', '/'],
    ['activity', '/'],
    ['history', '/'],
    ['jobs', '/'],
    ['queue', '/'],
    ['cost', '/'],
    ['costs', '/'],
    ['usage', '/'],
    ['billing', '/'],
    ['health', '/settings/health'],
    ['status', '/settings/health'],
    ['logs', '/settings/health'],
    ['incidents', '/settings/health'],
    ['troubleshooting', '/settings/health'],
    ['events', '/settings/health'],
    ['repositories', '/settings/health'],
    ['version', '/settings/health'],
    ['releases', '/settings/health'],
    ['builder', '/builder'],
    ['workflow', '/builder'],
    ['yaml', '/builder'],
    ['runs-on', '/builder'],
    ['label', '/builder'],
    ['labels', '/builder'],
    ['sizes', '/builder'],
    ['machine', '/builder'],
    ['instance', '/builder'],
    ['cpu', '/builder'],
    ['memory', '/builder'],
    ['disk', '/builder'],
    ['setup', '/setup'],
    ['onboarding', '/setup'],
    ['install', '/setup'],
    ['demo', '/setup'],
    ['team', '/settings/team'],
    ['member', '/settings/team'],
    ['members', '/settings/team'],
    ['user', '/settings/team'],
    ['users', '/settings/team'],
    ['people', '/settings/team'],
    ['invite', '/settings/team'],
    ['roles', '/settings/team'],
    ['access', '/settings/team'],
    ['permissions', '/settings/team'],
    ['admin', '/settings/team'],
    ['viewer', '/settings/team'],
    ['collaborators', '/settings/team'],
    ['uninstall', '/uninstall'],
    ['delete', '/uninstall'],
    ['remove', '/uninstall'],
    ['teardown', '/uninstall'],
    ['settings', '/settings'],
    ['account', '/settings'],
    ['profile', '/settings'],
    ['preferences', '/settings'],
    ['notifications', '/settings'],
    ['email', '/settings'],
    ['emails', '/settings'],
    ['reports', '/settings'],
    ['timezone', '/settings'],
    ['sessions', '/settings'],
    ['limit', '/settings/limits'],
    ['limits', '/settings/limits'],
    ['runner', '/settings/limits'],
    ['concurrency', '/settings/limits'],
    ['parallelism', '/settings/limits'],
    ['timeout', '/settings/limits'],
    ['timeouts', '/settings/limits'],
    ['lifetime', '/settings/limits'],
    ['retries', '/settings/limits'],
    ['fork', '/settings/limits'],
    ['forks', '/settings/limits'],
    ['spend', '/settings/limits'],
    ['spending', '/settings/limits'],
    ['budget', '/settings/limits'],
    ['budgets', '/settings/limits'],
    ['quota', '/settings/limits'],
    ['installation', '/settings/installation'],
    ['integration', '/settings/installation'],
    ['integrations', '/settings/installation'],
    ['webhook', '/settings/installation'],
    ['webhooks', '/settings/installation'],
    ['dns', '/settings/installation'],
    ['dkim', '/settings/installation'],
    ['spf', '/settings/installation'],
    ['sender', '/settings/installation'],
    ['getting started', '/setup'],
    ['pull requests', '/'],
    ['live board', '/'],
    ['max runners', '/settings/limits'],
    ['runner limits', '/settings/limits'],
    ['spending cap', '/settings/limits'],
    ['github app', '/settings/installation'],
    ['email setup', '/settings/installation'],
    ['time zone', '/settings'],
    ['sign out', '/settings'],
];

test('each word people type finds its page first', () => {
    expect(firstPage.map(([word]) => [word, found(word)[0]])).toEqual(firstPage);
});

test('words two pages share list both, and case and spaces do not matter', () => {
    expect(found('settings')).toEqual(['/settings', '/settings/limits', '/settings/installation']);
    expect(found('billing')).toEqual(['/', '/settings/limits']);
    expect(found('permissions')).toEqual(['/settings/team', '/settings/health']);
    expect(found('install')).toEqual(['/setup', '/settings/installation']);
    expect(found('runner')).toEqual(['/settings/limits']);
    expect(found(' Dashboard ')).toEqual(['/']);
});

test('keywords are lowercase', () => {
    const keywords = Object.values(pages).flatMap((page): readonly string[] => page.keywords);
    expect(keywords).toEqual(keywords.map((keyword) => keyword.toLowerCase()));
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
    ).toEqual(paths.filter((path) => !redirected.includes(path)).sort());
});
