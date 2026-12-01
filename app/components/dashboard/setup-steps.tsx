import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { CopyButton } from '~/components/app/copy-button';
import { Help } from '~/components/dashboard/job-field';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { costHelp, money, ratePerSecond } from '~/lib/activity';
import { instanceNames, instanceSpec, runnerLabel, type InstanceType } from '~/lib/cloudflare';
import { validatedForm } from '~/lib/form';
import { appEvents, appInstallUrl, appName, appNameLimit, appPermissions, appSchema } from '~/lib/github-app';
import { quantity } from '~/lib/jobs';
import { startInstallation, startManifest } from '~/lib/snapshot';
import { cn } from '~/lib/utils';
import type { Installation } from '~/lib/activity';
import type { Limits } from '~/lib/limits';
import type { Onboarding } from '~/lib/onboarding';

const largest = instanceNames.at(-1)!;
const hourly = (instance: InstanceType) => money(ratePerSecond(instance) * 3600);
const runsOn = (instance: InstanceType) => `runs-on: ${runnerLabel('${{ github.run_id }}', instance)}`;

const grants = [
    ...appPermissions.map(({ name, access, reason }) => ({ name, access, reason })),
    ...appEvents.map(({ name, reason }) => ({ name, access: 'subscribed', reason })),
];

const stages = [
    ['queued', 'Waiting for job'],
    ['running', 'Running'],
    ['succeeded', 'Succeeded'],
] as const;

function Complete({ children }: { children: ReactNode }): ReactNode {
    return (
        <p className="bg-success-surface text-success flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
            <Icon name="check" size={14} className="shrink-0" />
            {children}
        </p>
    );
}

export function External({ href, children }: { href: string; children: ReactNode }): ReactNode {
    return (
        <Button asChild variant="link" className="h-auto min-h-11 px-0 whitespace-normal has-[>svg]:px-0">
            <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
                <Icon name="arrow-up-right-from-square" size={12} />
            </a>
        </Button>
    );
}

function postManifest({ action, manifest }: { action: string; manifest: string }): void {
    const form = Object.assign(document.createElement('form'), { method: 'post', action });
    form.appendChild(Object.assign(document.createElement('input'), { type: 'hidden', name: 'manifest', value: manifest }));
    document.body.appendChild(form);
    form.submit();
}

function CreateAppForm({ organization, label }: { organization: string; label: string }): ReactNode {
    const [name, setName] = useState('');
    const start = useServerFn(startManifest);
    const mutation = useMutation({
        mutationFn: (data: { organization: string; name: string }) => start({ data }),
        onSuccess: postManifest,
    });
    useEffect(() => setName(appName(location.host)), []);

    function create(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const app = validatedForm(appSchema, event.currentTarget);
        if (app) mutation.mutate(app);
    }

    return (
        <form onSubmit={create} onInput={(event) => (event.target as HTMLInputElement).setCustomValidity('')} className="space-y-4">
            <div className="space-y-1.5">
                <Label htmlFor="app-organization">GitHub organization</Label>
                <Input
                    id="app-organization"
                    name="organization"
                    defaultValue={organization}
                    required
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-11 font-mono"
                />
            </div>
            <div className="space-y-1.5">
                <Label htmlFor="app-name">App name</Label>
                <Input
                    id="app-name"
                    name="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    maxLength={appNameLimit}
                    aria-describedby="app-name-hint"
                    className="h-11 font-mono"
                />
                <p id="app-name-hint" className="text-muted-foreground text-xs">
                    Must be unique across GitHub.
                </p>
            </div>
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
            <Button type="submit" variant="brand" disabled={mutation.isPending} className="min-h-11">
                <Icon name="github" size={16} />
                {label}
            </Button>
        </form>
    );
}

export function GitHubStep({
    organization,
    done,
    deleted,
    onContinue,
}: {
    organization: string;
    done: boolean;
    deleted: boolean;
    onContinue: () => void;
}): ReactNode {
    return (
        <>
            <p className="text-sm">
                You create a private GitHub App that you own. Its credentials stay in your Cloudflare account.
                <Help field="GitHub App">
                    A GitHub App is an integration with its own limited permissions. Private means only your account can install it.
                </Help>
            </p>
            <dl className="divide-y rounded-lg border">
                {grants.map(({ name, access, reason }) => (
                    <div key={name} className="space-y-1 px-3 py-3">
                        <dt className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                            {name}
                            <span className="text-muted-foreground text-xs font-normal capitalize">{access}</span>
                            {name === 'Administration' && (
                                <Help field="one-time runners">A runner that accepts a single job and is then removed from the repository.</Help>
                            )}
                            {name === 'Workflow job events' && <Help field="workflow job events">GitHub calls this the workflow_job webhook.</Help>}
                        </dt>
                        <dd className="text-muted-foreground text-sm">{reason}</dd>
                    </div>
                ))}
            </dl>
            {done ? (
                <>
                    <Complete>GitHub App created</Complete>
                    <Button className="min-h-11" onClick={onContinue}>
                        Continue
                    </Button>
                </>
            ) : (
                <>
                    {deleted && (
                        <p role="alert" className="text-destructive text-sm">
                            GitHub App was deleted. Create it again to keep running jobs.
                        </p>
                    )}
                    <CreateAppForm organization={organization} label={deleted ? 'Create again' : 'Create GitHub App'} />
                </>
            )}
        </>
    );
}

function InstallButton(): ReactNode {
    const start = useServerFn(startInstallation);
    const mutation = useMutation({ mutationFn: () => start(), onSuccess: (url) => location.assign(url) });
    return (
        <div className="space-y-2">
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
            <Button variant="brand" className="min-h-11" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
                <Icon name="github" size={16} />
                Install on GitHub
            </Button>
        </div>
    );
}

export function RepositoriesStep({
    installation,
    done,
    onContinue,
}: {
    installation: Installation;
    done: boolean;
    onContinue: () => void;
}): ReactNode {
    return (
        <>
            <p className="text-sm">Install your app on GitHub and pick which repositories can use these runners.</p>
            {done ? (
                <>
                    <Complete>Installed on {quantity(installation.repositories.length, 'repository', 'repositories')}</Complete>
                    <ul aria-label="Selected repositories" className="divide-y rounded-lg border font-mono text-sm">
                        {installation.repositories.map((repository) => (
                            <li key={repository} className="px-3 py-2.5 wrap-anywhere">
                                {repository}
                            </li>
                        ))}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <External href={appInstallUrl(installation.appSlug!)}>Change on GitHub</External>
                        <Button className="min-h-11" onClick={onContinue}>
                            Continue
                        </Button>
                    </div>
                </>
            ) : (
                <InstallButton />
            )}
            <p className="text-muted-foreground border-t pt-4 text-xs">
                Fork pull requests and contributor approval stay in GitHub, under each repository's Settings → Actions → General.
            </p>
        </>
    );
}

export function LimitsStep({ limits, onSaved }: { limits: Limits; onSaved: () => void }): ReactNode {
    return (
        <>
            <p className="text-sm">These cap what can run, and for how long, on your Cloudflare bill. You can change them later.</p>
            <div className="bg-muted rounded-lg px-3 py-3">
                <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold">
                    Up to {hourly(largest)} per runner-hour
                    <Help field="worst-case cost">{costHelp}</Help>
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                    Upper bound at Cloudflare list price on {largest}, the largest machine type; smaller types cost less. The maximum lifetime limits
                    how long one runner can accrue it.
                    <Help field="list price">The published price before any included allowance or discount.</Help>
                </p>
            </div>
            <LimitsForm key={Object.values(limits).join('-')} limits={limits} onSaved={onSaved}>
                <Button type="submit" variant="brand" className="min-h-11">
                    Save and continue
                </Button>
            </LimitsForm>
        </>
    );
}

export function TestStep({ firstJob, repositories }: { firstJob: Onboarding['firstJob']; repositories: readonly string[] }): ReactNode {
    const reached = stages.findIndex(([stage]) => stage === firstJob);
    const details = {
        none: 'No test job yet.',
        queued: 'GitHub queued the job. A container is starting for it.',
        running: 'A runner is running the job.',
        succeeded: 'The job passed, the container stopped and the runner was removed.',
    };
    return (
        <>
            <p className="text-sm">
                Add one of these lines to any job you want to run here. The name after <code>runner=</code> picks the Cloudflare machine type.
                <Help field="runs-on">The workflow setting that tells GitHub which runner a job needs.</Help>
            </p>
            <ul aria-label="Machine types" className="space-y-3">
                {instanceNames.map((instance) => (
                    <li key={instance} className="space-y-1.5">
                        <p className="text-muted-foreground text-xs">
                            {instanceSpec(instance)} · up to {hourly(instance)} per hour
                        </p>
                        <div className="bg-night flex flex-wrap items-center justify-end gap-2 rounded-lg p-3 text-white">
                            <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                                <code>{runsOn(instance)}</code>
                            </pre>
                            <CopyButton value={runsOn(instance)} variant="ghost" className="text-white hover:bg-white/15 hover:text-white" />
                        </div>
                    </li>
                ))}
            </ul>
            <ul aria-label="Actions pages" className="flex flex-wrap gap-x-5">
                {repositories.map((repository) => (
                    <li key={repository}>
                        <External href={`https://github.com/${repository}/actions`}>Open Actions for {repository}</External>
                    </li>
                ))}
            </ul>
            <div role="status" className="space-y-3 rounded-lg border p-3">
                <ol className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                    {stages.map(([stage, label], index) => (
                        <li
                            key={stage}
                            aria-current={firstJob === stage ? 'step' : undefined}
                            className={cn(
                                'flex items-center gap-1.5',
                                index > reached && 'text-muted-foreground',
                                firstJob === stage && 'font-semibold',
                                firstJob === 'succeeded' && 'text-success'
                            )}
                        >
                            {index < reached || firstJob === 'succeeded' ? (
                                <Icon name="check" size={12} />
                            ) : (
                                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                            )}
                            {label}
                        </li>
                    ))}
                </ol>
                <p className="text-muted-foreground text-sm wrap-anywhere">{details[firstJob]}</p>
            </div>
            {firstJob === 'succeeded' && (
                <>
                    <Complete>Installation verified</Complete>
                    <Button asChild variant="brand" className="min-h-11">
                        <Link to="/">Go to dashboard</Link>
                    </Button>
                </>
            )}
        </>
    );
}
