import type { ReactNode } from 'react';
import { CopyButton } from '~/components/app/copy-button';
import { External } from '~/components/dashboard/setup-steps';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { containerName, workerName, workerSettingsUrl } from '~/lib/cloudflare';
import type { Uninstalled } from '~/server/coordinator';

const installedWorker = () => (location.hostname.endsWith('.workers.dev') ? location.hostname.split('.')[0] : workerName);

function Command({ value }: { value: string }): ReactNode {
    return (
        <div className="bg-muted flex items-center justify-between gap-2 rounded-lg py-1 ps-3 pe-1">
            <code className="min-w-0 font-mono text-xs wrap-anywhere">{value}</code>
            <CopyButton value={value} variant="ghost" />
        </div>
    );
}

function Step({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <Card className="gap-3 py-5">
            <CardHeader className="px-4 sm:px-5">
                <CardTitle className="text-lg">
                    <h2>{title}</h2>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4 text-sm sm:px-5">{children}</CardContent>
        </Card>
    );
}

export function UninstallSteps({ app }: Uninstalled): ReactNode {
    const worker = installedWorker();
    return (
        <div className="max-w-2xl space-y-4">
            <div className="pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Finish uninstalling</h1>
                <p role="status" className="text-muted-foreground mt-2 text-sm">
                    This installation's data is erased and you are signed out. Keep this page open until you finish: it cannot be shown again.
                </p>
            </div>
            {app && (
                <Step title="Delete the GitHub App">
                    <p>
                        An app cannot delete itself. Open <strong>{app.slug}</strong> in {app.owner}, choose <strong>Advanced</strong>, then{' '}
                        <strong>Delete GitHub App</strong>.
                    </p>
                    <External href={`https://github.com/organizations/${app.owner}/settings/apps/${app.slug}`}>Open the app's settings</External>
                </Step>
            )}
            <Step title="Delete the Worker">
                <p>
                    Delete <strong>{worker}</strong> in the Cloudflare dashboard, or run:
                </p>
                <Command value={`npx wrangler delete --name ${worker}`} />
                <External href={workerSettingsUrl(worker)}>Open the Worker's settings</External>
            </Step>
            <Step title="Delete the container application and its images">
                <p>
                    Find the ID of <strong>{containerName}</strong>, then delete it:
                </p>
                <Command value="npx wrangler containers list" />
                <Command value="npx wrangler containers delete <CONTAINER_ID>" />
                <p>List the images, then delete each one that belongs to this installation:</p>
                <Command value="npx wrangler containers images list" />
                <Command value="npx wrangler containers images delete <IMAGE>:<TAG>" />
            </Step>
            <Step title="Delete the repository (optional)">
                <p>If you no longer want it, delete the repository the Deploy button copied into your Git account.</p>
            </Step>
        </div>
    );
}
