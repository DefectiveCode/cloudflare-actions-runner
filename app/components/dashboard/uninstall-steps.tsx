import type { ReactNode } from 'react';
import { CopyCommand } from '~/components/app/copy-command';
import { SectionCard } from '~/components/app/section-card';
import { External } from '~/components/dashboard/setup-steps';
import { workersDashboardUrl } from '~/lib/cloudflare';
import type { Uninstalled } from '~/server/coordinator';

export function UninstallSteps({ app }: Uninstalled): ReactNode {
    return (
        <div className="space-y-4 text-sm">
            <SectionCard title="Delete the Worker">
                <p>
                    In your copy of the repository, run this. It reads the Worker's name from <code className="font-mono">wrangler.jsonc</code>. When
                    it offers to delete the Worker's container applications too, answer yes.
                </p>
                <CopyCommand value="npx wrangler delete" />
                <p>Or delete the Worker in the Cloudflare dashboard. That leaves its container application behind: find its ID and delete it.</p>
                <External href={workersDashboardUrl}>Open Workers & Pages</External>
                <CopyCommand value="npx wrangler containers list" />
                <CopyCommand value="npx wrangler containers delete <CONTAINER_ID>" />
            </SectionCard>
            <SectionCard title="Delete the container images">
                <p>List the images, then delete each one that belongs to this installation.</p>
                <CopyCommand value="npx wrangler containers images list" />
                <CopyCommand value="npx wrangler containers images delete <IMAGE>:<TAG>" />
            </SectionCard>
            {app && (
                <SectionCard title="Delete the GitHub App">
                    <p>
                        An app cannot delete itself. Open <strong>{app.slug}</strong> in {app.owner}, choose <strong>Advanced</strong>, then{' '}
                        <strong>Delete GitHub App</strong>.
                    </p>
                    <External href={`https://github.com/organizations/${app.owner}/settings/apps/${app.slug}`}>Open the app's settings</External>
                </SectionCard>
            )}
            <SectionCard title="Delete the repository (optional)">
                <p>If you no longer want it, delete your copy of the repository once the steps above are done.</p>
            </SectionCard>
        </div>
    );
}
