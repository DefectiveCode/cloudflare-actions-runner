import { defaultFilter } from 'cmdk';
import { sortBy } from 'es-toolkit';

export const pages = {
    dashboard: {
        to: '/',
        title: 'Dashboard',
        admin: false,
        keywords: [
            'home',
            'overview',
            'live board',
            'activity',
            'history',
            'jobs',
            'queue',
            'pull requests',
            'failures',
            'costs',
            'usage',
            'billing',
        ],
    },
    builder: {
        to: '/builder',
        title: 'Workflow builder',
        admin: false,
        keywords: ['yaml', 'runs-on', 'labels', 'sizes', 'machine types', 'instance types', 'cpu', 'memory', 'disk', 'example workflow'],
    },
    setup: {
        to: '/setup',
        title: 'Setup guide',
        admin: true,
        keywords: ['getting started', 'onboarding', 'install', 'connect github', 'choose repositories', 'demo', 'test run'],
    },
    team: {
        to: '/settings/team',
        title: 'Team',
        tab: 'Team',
        admin: true,
        keywords: ['members', 'users', 'people', 'invites', 'roles', 'access', 'permissions', 'admins', 'viewers', 'collaborators'],
    },
    uninstall: {
        to: '/uninstall',
        title: 'Uninstall',
        admin: true,
        keywords: ['delete', 'remove', 'teardown', 'delete worker', 'durable objects'],
    },
    settings: {
        to: '/settings',
        title: 'Settings',
        tab: 'Your settings',
        admin: false,
        keywords: [
            'your settings',
            'account',
            'profile',
            'preferences',
            'notifications',
            'emails',
            'reports',
            'time zone',
            'timezone',
            'sessions',
            'sign out',
        ],
    },
    limits: {
        to: '/settings/limits',
        title: 'Limits',
        tab: 'Limits',
        admin: true,
        keywords: [
            'settings',
            'runner limits',
            'max runners',
            'concurrency',
            'parallelism',
            'unclaimed timeout',
            'timeouts',
            'maximum lifetime',
            'retries',
            'forks',
            'forked pull requests',
            'spending cap',
            'budgets',
            'quotas',
            'usage',
            'billing',
        ],
    },
    installation: {
        to: '/settings/installation',
        title: 'Installation',
        tab: 'Installation',
        admin: true,
        keywords: ['settings', 'github app', 'integrations', 'webhooks', 'email setup', 'sending domain', 'dns', 'dkim', 'spf', 'sender'],
    },
    health: {
        to: '/settings/health',
        title: 'System health',
        tab: 'System health',
        admin: true,
        keywords: [
            'health',
            'status',
            'logs',
            'incidents',
            'troubleshooting',
            'events',
            'repositories',
            'version',
            'releases',
            'app permissions',
            'permissions',
            'webhooks',
            'webhook delivery',
            'email status',
            'capacity',
            'updates',
        ],
    },
} as const;

export const futureRunnerTroubleshootingDocsUrl = 'https://defectivecode.com/docs/runners/troubleshooting';

const minimumScore = 0.5;

export type Page = (typeof pages)[keyof typeof pages];

export const pagesFor = <Listed extends Page>(admin: boolean, listed: readonly Listed[]) => listed.filter((page) => admin || !page.admin);

export function matchingPages(query: string, admin: boolean): Page[] {
    if (!query.trim()) return [];
    const scored = pagesFor<Page>(admin, Object.values(pages)).map((page) => ({
        page,
        score: Math.max(...[page.title, ...page.keywords].map((term) => defaultFilter(term.toLowerCase(), query.trim().toLowerCase()))),
    }));
    return sortBy(
        scored.filter(({ score }) => score >= minimumScore),
        [({ score }) => -score]
    ).map(({ page }) => page);
}
