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

export const appInstallUrl = (slug: string) => `https://github.com/apps/${slug}/installations/new`;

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
    default_events: ['workflow_job', 'workflow_run'],
    default_permissions: { administration: 'write', actions: 'read', metadata: 'read' },
});
