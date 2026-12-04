import { useState, type ReactNode } from 'react';
import { CodeBlock } from '~/components/app/code-block';
import { SectionCard } from '~/components/app/section-card';
import { Segmented } from '~/components/app/segmented';
import { External } from '~/components/dashboard/external';
import { containersDashboardUrl, durableObjectsDashboardUrl, workerName, workerSettingsUrl, workersDashboardUrl } from '~/lib/cloudflare';
import { appSettingsUrl } from '~/lib/github-app';
import type { Uninstalled } from '~/server/coordinator';

const ways = [
    ['dashboard', 'Dashboard'],
    ['cli', 'CLI'],
] as const;

type Way = (typeof ways)[number][0];

export function UninstallSteps({ app }: Uninstalled): ReactNode {
    const [way, setWay] = useState<Way>('dashboard');
    const cli = way === 'cli';
    return (
        <div className="space-y-4 text-sm">
            <div className="flex">
                <Segmented label="Show steps for" value={way} options={ways} onChange={setWay} />
            </div>
            <SectionCard title="Delete the Worker">
                {cli ? (
                    <>
                        <p>
                            In your copy of the repository, run this. It reads the Worker's name from{' '}
                            <code className="font-mono">wrangler.jsonc</code>. When it offers to delete the Worker's containers too, answer yes.
                        </p>
                        <CodeBlock lang="shellscript" code="npx wrangler delete" />
                        <p>If you answered no, find the container application's ID and delete it.</p>
                        <CodeBlock lang="shellscript" code="npx wrangler containers list" />
                        <CodeBlock lang="shellscript" code="npx wrangler containers delete <CONTAINER_ID>" />
                    </>
                ) : (
                    <>
                        <p>
                            Open the Worker's settings and choose <strong>Delete</strong>. It is named <code className="font-mono">{workerName}</code>{' '}
                            unless you renamed it when you deployed.
                        </p>
                        <div className="flex flex-wrap gap-x-5">
                            <External href={workerSettingsUrl(workerName)}>Open this Worker's settings</External>
                            <External href={workersDashboardUrl}>Open Workers & Pages</External>
                        </div>
                        <p>
                            Deleting the Worker here can leave its container application behind. Check Containers, and if it is still listed, delete
                            it with the commands under CLI.
                        </p>
                        <External href={containersDashboardUrl}>Open Containers</External>
                    </>
                )}
            </SectionCard>
            <SectionCard title="Delete the container images">
                <p>
                    {cli
                        ? 'List the images, then delete each one that belongs to this installation.'
                        : 'Images in Cloudflare’s registry are removed from the command line. Switch to CLI for the two commands.'}
                </p>
                {cli && (
                    <>
                        <CodeBlock lang="shellscript" code="npx wrangler containers images list" />
                        <CodeBlock lang="shellscript" code="npx wrangler containers images delete <IMAGE>:<TAG>" />
                    </>
                )}
            </SectionCard>
            <SectionCard title="Check Durable Object storage">
                <p>
                    Deleting the Worker removes its associated resources, including its stored data. Confirm that no Durable Object namespace from
                    this Worker is still listed.{cli && ' There is no wrangler command that lists them.'}
                </p>
                <External href={durableObjectsDashboardUrl}>Open Durable Objects</External>
            </SectionCard>
            {app && (
                <SectionCard title="Delete the GitHub App">
                    <p>
                        An app cannot delete itself. Open <strong>{app.slug}</strong> in {app.owner}, choose <strong>Advanced</strong>, then{' '}
                        <strong>Delete GitHub App</strong>.{cli && ' The gh command line cannot delete an app, so this step stays in GitHub.'}
                    </p>
                    <External href={appSettingsUrl(app)}>Open the app's settings</External>
                </SectionCard>
            )}
            <SectionCard title="Delete the repository (optional)">
                {cli ? (
                    <>
                        <p>If you no longer want your copy of the repository, give gh permission to delete, then delete it.</p>
                        <CodeBlock lang="shellscript" code="gh auth refresh -s delete_repo" />
                        <CodeBlock lang="shellscript" code="gh repo delete <OWNER>/<REPOSITORY>" />
                    </>
                ) : (
                    <p>
                        If you no longer want your copy of the repository, open it on GitHub and choose <strong>Settings</strong>, then{' '}
                        <strong>Delete this repository</strong>.
                    </p>
                )}
            </SectionCard>
        </div>
    );
}
