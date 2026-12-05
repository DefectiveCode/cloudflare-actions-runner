import { defaultFilter } from 'cmdk';
import { sortBy } from 'es-toolkit';

export const pages = {
    dashboard: { to: '/', title: 'Dashboard', admin: false, keywords: ['home', 'overview', 'live board', 'activity', 'history'] },
    health: { to: '/health', title: 'Health', admin: false, keywords: ['status', 'github app', 'permissions', 'version', 'webhook'] },
    builder: { to: '/builder', title: 'Workflow builder', admin: false, keywords: ['yaml', 'runs-on', 'machine type', 'size'] },
    setup: { to: '/setup', title: 'Setup guide', admin: true, keywords: ['onboarding', 'install', 'demo', 'repositories', 'test'] },
    team: { to: '/team', title: 'Team', admin: true, keywords: ['members', 'invite', 'roles', 'access'] },
    uninstall: { to: '/uninstall', title: 'Uninstall', admin: true, keywords: ['remove', 'delete'] },
    settings: {
        to: '/settings',
        title: 'Settings',
        tab: 'Your settings',
        admin: false,
        keywords: ['your settings', 'email', 'time zone', 'profile', 'sessions'],
    },
    limits: {
        to: '/settings/limits',
        title: 'Limits',
        tab: 'Limits',
        admin: true,
        keywords: ['settings', 'runner limits', 'spending cap', 'concurrency', 'fork'],
    },
    installation: {
        to: '/settings/installation',
        title: 'Installation',
        tab: 'Installation',
        admin: true,
        keywords: ['settings', 'github app', 'email setup', 'sender'],
    },
} as const;

const minimumScore = 0.5;

export type Page = (typeof pages)[keyof typeof pages];

export const pagesFor = <Listed extends Page>(admin: boolean, listed: readonly Listed[]) => listed.filter((page) => admin || !page.admin);

export function matchingPages(query: string, admin: boolean): Page[] {
    if (!query.trim()) return [];
    const scored = pagesFor<Page>(admin, Object.values(pages)).map((page) => ({
        page,
        score: defaultFilter(page.title, query.trim(), [...page.keywords]),
    }));
    return sortBy(
        scored.filter(({ score }) => score >= minimumScore),
        [({ score }) => -score]
    ).map(({ page }) => page);
}
