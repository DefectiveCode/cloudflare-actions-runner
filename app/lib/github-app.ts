import { z } from 'zod';
import { workerName } from './cloudflare';
import { authPath } from './session';

export const manifestCallbackPath = '/github/created';
export const installedPath = '/github/installed';
export const webhookPath = '/github/webhook';
export const appNameLimit = 34;

export const appSchema = z.object({
    organization: z
        .string()
        .trim()
        .regex(/^[a-z\d][a-z\d-]{0,38}$/i, 'Enter the organization login, as it appears in its GitHub URL.'),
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
        name: 'Administration',
        reason: 'Registers a one-time runner for the repository that has a waiting job.',
    },
    { permission: 'checks', access: 'write', name: 'Checks', reason: 'Posts a check on the commit that links to the run here.' },
    { permission: 'actions', access: 'read', name: 'Actions', reason: 'Sees whether each job is queued, running or finished.' },
    { permission: 'contents', access: 'read', name: 'Contents', reason: 'Reads the workflow file to draw how a run\u2019s jobs connect.' },
    { permission: 'metadata', access: 'read', name: 'Metadata', reason: 'Lists the repositories the app is installed on. GitHub requires it.' },
    {
        permission: 'email_addresses',
        access: 'read',
        name: 'Email addresses',
        reason: 'Stores the verified primary email of each member who signs in.',
        account: true,
    },
] as const;

export const appEvents = [
    { event: 'workflow_job', name: 'Workflow job events', reason: 'GitHub notifies this installation when a job is queued, starts or completes.' },
    { event: 'workflow_run', name: 'Workflow run events', reason: 'Links jobs to their branch, commit and pull request.' },
] as const;

export const appSettingsUrl = (organization: string, slug: string) => `https://github.com/organizations/${organization}/settings/apps/${slug}`;

export const registrationUrl = (organization: string, state: string) =>
    `https://github.com/organizations/${organization}/settings/apps/new?state=${state}`;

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

export type AccessCheck = { name: string; needs: string; state: AccessState };

export type InstalledAccess = { checks: AccessCheck[]; installationUrl: string };

export type AppAccess = InstalledAccess & { permissionsUrl: string };

export function compareAccess(app: AppGrants, installation: AppGrants): AccessCheck[] {
    const state = (has: (grants: AppGrants) => boolean): AccessState => (has(installation) ? 'ok' : has(app) ? 'pending' : 'missing');
    return [
        ...appPermissions.map((required) => {
            const { permission, access, name } = required;
            const granted = ({ permissions }: AppGrants) => accessLevels.indexOf(permissions?.[permission] ?? '') >= accessLevels.indexOf(access);
            if (!('account' in required)) return { name, needs: access, state: state(granted) };
            return { name, needs: access, state: granted(app) ? ('ok' as const) : ('missing' as const) };
        }),
        ...appEvents.map(({ event, name }) => ({ name, needs: 'subscribed', state: state(({ events }) => !!events?.includes(event)) })),
    ];
}
