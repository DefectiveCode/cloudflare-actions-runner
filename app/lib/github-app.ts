import { z } from 'zod';
import { workerName } from './cloudflare';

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
    { permission: 'actions', access: 'read', name: 'Actions', reason: 'Sees whether each job is queued, running or finished.' },
    { permission: 'contents', access: 'read', name: 'Contents', reason: 'Reads the workflow file to draw how a run\u2019s jobs connect.' },
    { permission: 'metadata', access: 'read', name: 'Metadata', reason: 'Lists the repositories the app is installed on. GitHub requires it.' },
] as const;

export const appEvents = [
    { event: 'workflow_job', name: 'Workflow job events', reason: 'GitHub notifies this installation when a job is queued, starts or completes.' },
    { event: 'workflow_run', name: 'Workflow run events', reason: 'Links jobs to their branch, commit and pull request.' },
] as const;

export const registrationUrl = (organization: string, state: string) =>
    `https://github.com/organizations/${organization}/settings/apps/new?state=${state}`;

export const appManifest = (origin: string, name: string) => ({
    name,
    url: origin,
    hook_attributes: { url: `${origin}${webhookPath}` },
    redirect_url: `${origin}${manifestCallbackPath}`,
    setup_url: `${origin}${installedPath}`,
    setup_on_update: true,
    public: false,
    default_events: appEvents.map(({ event }) => event),
    default_permissions: Object.fromEntries(appPermissions.map(({ permission, access }) => [permission, access])),
});
