import { z } from 'zod';
import { workerName } from './cloudflare';
import { loginPattern } from './github-account';
import { authPath } from './session';

export const manifestCallbackPath = '/github/created';
export const installedPath = '/github/installed';
export const webhookPath = '/github/webhook';
export const appNameLimit = 34;

export const appSchema = z.object({
    organization: z.string().trim().regex(loginPattern, 'Enter the organization login, as it appears in its GitHub URL.').optional(),
    name: z.string().trim().min(1, 'Enter a name for the app.').max(appNameLimit, `Use at most ${appNameLimit} characters.`),
});

export const appName = (host: string) =>
    host
        .replace(/\.workers\.dev$/, '')
        .replace(workerName, 'runner')
        .replace(/[.:]/g, '-')
        .slice(0, appNameLimit);

export const appInstallUrl = (slug: string, state?: string) => `https://github.com/apps/${slug}/installations/new${state ? `?state=${state}` : ''}`;

export const appPermissions = [
    {
        permission: 'administration',
        access: 'write',
        scope: 'Repository permissions',
        name: 'Administration',
        reason: 'Registers a one-time runner for the repository that has a waiting job.',
    },
    {
        permission: 'checks',
        access: 'write',
        scope: 'Repository permissions',
        name: 'Checks',
        reason: 'Posts a check on the commit that links to the run here.',
    },
    {
        permission: 'actions',
        access: 'write',
        scope: 'Repository permissions',
        name: 'Actions',
        reason: 'Sees whether each job is queued, running or finished, and starts the demo workflow when you ask.',
    },
    {
        permission: 'contents',
        access: 'read',
        scope: 'Repository permissions',
        name: 'Contents',
        reason: 'Reads the workflow file to draw how a run\u2019s jobs connect.',
    },
    {
        permission: 'members',
        access: 'read',
        scope: 'Organization permissions',
        name: 'Members',
        reason: 'Checks that someone who signs in belongs to your organization. Only used when you let members sign in without an invite.',
    },
    {
        permission: 'metadata',
        access: 'read',
        scope: 'Repository permissions',
        name: 'Metadata',
        reason: 'Lists the repositories the app is installed on. GitHub requires it.',
    },
] as const;

export const appEvents = [
    { event: 'workflow_job', name: 'Workflow job events', reason: 'GitHub notifies this installation when a job is queued, starts or completes.' },
    { event: 'workflow_run', name: 'Workflow run events', reason: 'Links jobs to their branch, commit and pull request.' },
] as const;

const accountUrl = (organization?: string) => (organization ? `https://github.com/organizations/${organization}` : 'https://github.com');

export const appSettingsUrl = ({ owner, slug, personal }: { owner: string; slug: string; personal: boolean }) =>
    `${accountUrl(personal ? undefined : owner)}/settings/apps/${slug}`;

export const appPermissionsUrl = (app: { owner: string; slug: string; personal: boolean }) => `${appSettingsUrl(app)}/permissions`;

export const appAdvancedUrl = (app: { owner: string; slug: string; personal: boolean }) => `${appSettingsUrl(app)}/advanced`;

export const registrationUrl = (organization: string | undefined, state: string) => `${accountUrl(organization)}/settings/apps/new?state=${state}`;

export const appManifest = (origin: string, name: string) => ({
    name,
    url: origin,
    hook_attributes: { url: `${origin}${webhookPath}` },
    redirect_url: `${origin}${manifestCallbackPath}`,
    callback_urls: [`${origin}${authPath}/callback/github`],
    setup_url: `${origin}${installedPath}`,
    setup_on_update: true,
    public: false,
    default_events: appEvents.map(({ event }) => event),
    default_permissions: Object.fromEntries(appPermissions.map(({ permission, access }) => [permission, access])),
});

const accessLevels = ['read', 'write', 'admin'];

export type AppGrants = { permissions?: Readonly<Record<string, string | undefined>>; events?: readonly string[] };

export type AccessState = 'ok' | 'pending' | 'missing';

export type AccessCheck = {
    kind: 'permission' | 'event';
    key: string;
    scope: string;
    name: string;
    needs: string;
    has: string;
    reason: string;
    state: AccessState;
    optional?: boolean;
};

export type InstalledAccess = { checks: AccessCheck[]; installationUrl: string };

export type AppAccess = InstalledAccess & { permissionsUrl: string };

export const accessLevelNames: Record<string, string> = {
    none: 'No access',
    read: 'Read-only',
    write: 'Read and write',
    admin: 'Admin',
    subscribed: 'Subscribed',
    'not subscribed': 'Not subscribed',
};

export const memberSignInPermission = 'members';

export const withMemberSignIn = (checks: readonly AccessCheck[], organization: boolean, enabled: boolean): AccessCheck[] =>
    checks
        .filter(({ key }) => key !== memberSignInPermission || organization)
        .map((check) => (check.key === memberSignInPermission ? { ...check, optional: !enabled } : check));

export const failingChecks = ({ checks }: AppAccess, only?: readonly string[]) =>
    checks.filter(({ key, state, optional }) => state !== 'ok' && (only ? only.includes(key) : !optional));

export const permissionRequestUrl = (installationUrl: string) => `${installationUrl}/permissions/update`;

export function compareAccess(app: AppGrants, installation: AppGrants): AccessCheck[] {
    const state = (has: (grants: AppGrants) => boolean): AccessState => (has(installation) ? 'ok' : has(app) ? 'pending' : 'missing');
    return [
        ...appPermissions.map(({ permission, access, scope, name, reason }): AccessCheck => ({
            kind: 'permission',
            key: permission,
            scope,
            name,
            needs: access,
            has: installation.permissions?.[permission] ?? 'none',
            reason,
            state: state(({ permissions }) => accessLevels.indexOf(permissions?.[permission] ?? '') >= accessLevels.indexOf(access)),
        })),
        ...appEvents.map(({ event, name, reason }): AccessCheck => ({
            kind: 'event',
            key: event,
            scope: 'Subscribe to events',
            name,
            needs: 'subscribed',
            has: installation.events?.includes(event) ? 'subscribed' : 'not subscribed',
            reason,
            state: state(({ events }) => !!events?.includes(event)),
        })),
    ];
}
