import type { EmailSettings, SendFailure } from '../email';
import { compareAccess, appEvents, appPermissions, withMemberSignIn, type AppAccess } from '../github-app';
import type { SearchHit, SearchResults } from '../search';
import type { Invite, MemberSignIn, Team, TeamMember } from '../team';
import type { RunnerOutput } from '../runner-log';
import { day, iso, longBranch, longRepository, longTitle, sha, unbroken } from './names';

export const emailSettings = (changes: Partial<EmailSettings> = {}): EmailSettings => ({
    enabled: false,
    domain: null,
    timeZone: null,
    address: null,
    verified: false,
    suggested: 'octocat@users.noreply.github.com',
    subscriptions: { weekly: true, daily: false, upgrade: true },
    ...changes,
});

export const emailSaved = emailSettings({ domain: 'runners.example.com', timeZone: 'America/Chicago', address: 'octocat@example.com' });

export const emailWaiting = emailSettings({ ...emailSaved, enabled: true });

export const emailDone = emailSettings({ ...emailSaved, enabled: true, verified: true });

export const emailLong = emailSettings({
    enabled: true,
    domain: `reports.${'a-very-long-subdomain-label.'.repeat(3)}example.com`,
    timeZone: 'America/Argentina/ComodRivadavia',
    address: `${unbroken}@${'long-domain-name-'.repeat(3)}example.com`,
});

export const sendFailures: readonly SendFailure[] = [
    { type: 'weekly', period: '2026-11-30', name: 'octocat', state: 'failed', attempts: 5, error: 'E_SENDER_NOT_VERIFIED', at: iso(day) },
    { type: 'daily', period: '2026-12-03', name: 'hubot', state: 'unknown', attempts: 1, error: null, at: iso(day * 2) },
    { type: 'upgrade', period: '12.40.118', name: unbroken, state: 'unprepared', attempts: 0, error: `${longTitle} ${unbroken}`, at: iso(day * 13) },
];

const permissions = Object.fromEntries(appPermissions.map(({ permission, access }) => [permission, access]));
const events = appEvents.map(({ event }) => event);
const granted = { permissions, events };
const urls = {
    installationUrl: 'https://github.com/organizations/acme/settings/installations/12345678',
    permissionsUrl: 'https://github.com/organizations/acme/settings/apps/acme-runners/permissions',
};
const appWithoutActionsWrite = { permissions: { ...permissions, actions: 'read' }, events };
const { members: _members, ...permissionsWithoutMembers } = permissions;
const appWithoutMembers = { permissions: permissionsWithoutMembers, events };

export const access: Record<'ok' | 'pending' | 'missing' | 'appWithoutActionsWrite' | 'appWithoutMembers', AppAccess> = {
    ok: { checks: compareAccess(granted, granted), ...urls },
    pending: { checks: compareAccess(granted, { permissions: { metadata: 'read' }, events: [] }), ...urls },
    missing: { checks: compareAccess({}, {}), ...urls },
    appWithoutActionsWrite: { checks: compareAccess(appWithoutActionsWrite, appWithoutActionsWrite), ...urls },
    appWithoutMembers: { checks: withMemberSignIn(compareAccess(appWithoutMembers, appWithoutMembers), true, true), ...urls },
};

export const registeredApp = { app: { owner: 'acme', slug: 'acme-runners', personal: false } };

export const longApp = { app: { owner: unbroken.slice(0, 39), slug: unbroken.slice(0, 34), personal: true } };

export const members: readonly TeamMember[] = [
    { id: 'ada', name: 'Ada Lovelace', image: '/defective-code-mark.png', role: 'admin' },
    { id: 'grace', name: 'Grace Hopper', image: null, role: 'admin' },
    { id: 'linus', name: 'linus', image: null, role: 'viewer' },
];

export const signIns = {
    off: { available: true, organization: 'acme', enabled: false, role: 'viewer' },
    viewer: { available: true, organization: 'acme', enabled: true, role: 'viewer' },
    admin: { available: true, organization: 'acme', enabled: true, role: 'admin' },
    personal: { available: false, organization: '', enabled: false, role: 'viewer' },
} as const satisfies Record<string, MemberSignIn>;

export const teamOf = (signIn: MemberSignIn = signIns.off, own: readonly TeamMember[] = members, pending: readonly Invite[] = []): Team => ({
    members: [...own],
    invites: [...pending],
    signIn,
});

export const lastAdmin: readonly TeamMember[] = [members[0], members[2]];

export const longMembers: readonly TeamMember[] = [
    { id: 'long', name: 'Maximiliana Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh', image: null, role: 'admin' },
    { id: 'token', name: unbroken.slice(0, 39), image: null, role: 'viewer' },
];

export const manyMembers: readonly TeamMember[] = Array.from({ length: 25 }, (_, index) => ({
    id: `member-${index}`,
    name: `Member ${index + 1}`,
    image: null,
    role: index < 2 ? 'admin' : 'viewer',
}));

export const invites: readonly Invite[] = [
    { githubId: '1', login: 'octocat', image: null, role: 'viewer' },
    { githubId: '2', login: unbroken.slice(0, 39), image: null, role: 'admin' },
];

const hit = (index: number, changes: Partial<SearchHit> = {}): SearchHit => ({
    repoId: 1,
    repository: 'acme/widgets',
    runId: 700 + index,
    jobId: 800 + index,
    branch: 'feat/checkout',
    sha,
    workflow: 'CI',
    name: `test (${index})`,
    title: 'Add one-click checkout',
    prNumber: 482,
    at: iso(index * 4000),
    result: (['Succeeded', 'Job failed', 'Running', 'Queued', 'Canceled', 'Runner problem', 'Failed'] as const)[index % 7],
    ...changes,
});

const long = { repository: longRepository, branch: longBranch, title: longTitle, workflow: longTitle, name: unbroken, prNumber: 1234567 };

export const searchResults: SearchResults = {
    pullRequests: [hit(1), hit(2, long)],
    runs: [hit(3), hit(4, { title: '', workflow: '' }), hit(5, long)],
    jobs: [hit(6), hit(7, long), hit(8), hit(9)],
    branches: [hit(10, { branch: 'main' }), hit(11, long)],
};

export const noResults: SearchResults = { pullRequests: [], runs: [], jobs: [], branches: [] };

export const runnerOutputs: Record<'typical' | 'long' | 'empty', RunnerOutput> = {
    typical: {
        log: '√ Connected to GitHub\n2026-12-04 10:00:00Z: Listening for Jobs\n2026-12-04 10:00:05Z: Running job: test\nAn error occurred: No space left on device',
        exit: 'The container exited with code 1.',
    },
    long: {
        log: Array.from({ length: 300 }, (_, index) => `line ${index + 1} ${index % 40 === 0 ? unbroken.repeat(3) : 'ok'}`).join('\n'),
        exit: null,
    },
    empty: { log: null, exit: null },
};

export const demoRepositories = [
    { repoId: 1, repository: 'acme/widgets' },
    { repoId: 2, repository: longRepository },
];
