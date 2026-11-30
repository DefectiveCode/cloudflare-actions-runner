import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Help } from '~/components/dashboard/job-field';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { costHelp, listRate, money } from '~/lib/activity';
import { duration } from '~/lib/jobs';
import { releaseLimits, useLimits } from '~/lib/limits';
import { mockTestRun } from '~/lib/mock';
import { cn } from '~/lib/utils';
import type { Installation } from '~/lib/activity';
import type { Onboarding } from '~/lib/onboarding';

const line = 'runs-on: cloudflare=${{ github.run_id }}/runner=2cpu-linux-x64';

const permissions = [
    ['Administration', 'Write', 'Registers a one-time runner for the repository that has a waiting job.'],
    ['Actions', 'Read', 'Sees whether each job is queued, running or finished.'],
    ['Workflow job events', 'Subscribed', 'GitHub notifies this installation when a job is queued, starts or completes.'],
] as const;

const stages = [
    ['queued', 'Waiting for job'],
    ['running', 'Running'],
    ['succeeded', 'Succeeded'],
] as const;

const runActions = {
    none: { label: 'Run test workflow', next: 'queued' },
    queued: { label: 'Simulate: runner picks up the job', next: 'running' },
    running: { label: 'Simulate: job finishes', next: 'succeeded' },
} as const;

function Complete({ children }: { children: ReactNode }): ReactNode {
    return (
        <p className="bg-success-surface text-success flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
            <Icon name="check" size={14} className="shrink-0" />
            {children}
        </p>
    );
}

function External({ href, children }: { href: string; children: ReactNode }): ReactNode {
    return (
        <Button asChild variant="link" className="h-auto min-h-11 px-0 whitespace-normal has-[>svg]:px-0">
            <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
                <Icon name="arrow-up-right-from-square" size={12} />
            </a>
        </Button>
    );
}

export function GitHubStep({ done, onCreate, onContinue }: { done: boolean; onCreate: () => void; onContinue: () => void }): ReactNode {
    return (
        <>
            <p className="text-sm">
                You create a private GitHub App that you own. Its credentials stay in your Cloudflare account.
                <Help field="GitHub App">
                    A GitHub App is an integration with its own limited permissions. Private means only your account can install it.
                </Help>
            </p>
            <dl className="divide-y rounded-lg border">
                {permissions.map(([name, access, reason]) => (
                    <div key={name} className="space-y-1 px-3 py-3">
                        <dt className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                            {name}
                            <span className="text-muted-foreground text-xs font-normal">{access}</span>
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
                <div className="space-y-2">
                    <Button variant="brand" className="min-h-11" onClick={onCreate}>
                        <Icon name="github" size={16} />
                        Create GitHub App
                    </Button>
                    <p className="text-muted-foreground text-xs">Opens GitHub, then returns you here.</p>
                </div>
            )}
        </>
    );
}

export function RepositoriesStep({
    installation,
    done,
    onInstall,
    onContinue,
}: {
    installation: Installation;
    done: boolean;
    onInstall: () => void;
    onContinue: () => void;
}): ReactNode {
    return (
        <>
            <p className="text-sm">Install your app on GitHub and pick which repositories can use these runners.</p>
            {done ? (
                <>
                    <Complete>Installed on {installation.repositories.length} repositories</Complete>
                    <ul aria-label="Selected repositories" className="divide-y rounded-lg border font-mono text-sm">
                        {installation.repositories.map((repository) => (
                            <li key={repository} className="px-3 py-2.5 wrap-anywhere">
                                {repository}
                            </li>
                        ))}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <External href={`https://github.com/organizations/${installation.organization}/settings/installations`}>
                            Change on GitHub
                        </External>
                        <Button className="min-h-11" onClick={onContinue}>
                            Continue
                        </Button>
                    </div>
                </>
            ) : (
                <div className="space-y-2">
                    <Button variant="brand" className="min-h-11" onClick={onInstall}>
                        <Icon name="github" size={16} />
                        Install on GitHub
                    </Button>
                    <p className="text-muted-foreground text-xs">Opens GitHub, then returns you here.</p>
                </div>
            )}
            <p className="text-muted-foreground border-t pt-4 text-xs">
                Fork pull requests and contributor approval stay in GitHub, under each repository's Settings → Actions → General.
            </p>
        </>
    );
}

export function LimitsStep({ onSaved }: { onSaved: () => void }): ReactNode {
    const limits = useLimits(releaseLimits);
    return (
        <>
            <p className="text-sm">These cap what can run, and for how long, on your Cloudflare bill. You can change them later.</p>
            <div className="bg-muted rounded-lg px-3 py-3">
                <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-semibold">
                    Up to {money(listRate * 3600)} per runner-hour
                    <Help field="worst-case cost">{costHelp}</Help>
                </p>
                <p className="text-muted-foreground mt-1 text-xs">
                    Upper bound at Cloudflare list price on standard-3. The maximum lifetime limits how long one runner can accrue it.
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

export function TestStep({ firstJob, onRun }: { firstJob: Onboarding['firstJob']; onRun: (next: Onboarding['firstJob']) => void }): ReactNode {
    const [copied, setCopied] = useState(false);
    const reached = stages.findIndex(([stage]) => stage === firstJob);
    const details = {
        none: 'No test job yet.',
        queued: 'GitHub queued the job. A container is starting for it.',
        running: `${mockTestRun.runnerName} · ${duration(mockTestRun.elapsedSeconds)} elapsed`,
        succeeded: 'The job passed, the container stopped and the runner was removed.',
    };
    return (
        <>
            <p className="text-sm">
                The test workflow uses this line. Add the same line to any job you want to run here.
                <Help field="runs-on">The workflow setting that tells GitHub which runner a job needs.</Help>
            </p>
            <div className="bg-night flex flex-wrap items-center justify-end gap-2 rounded-lg p-3 text-white">
                <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                    <code>{line}</code>
                </pre>
                <Button
                    variant="ghost"
                    className="min-h-11 text-white hover:bg-white/15 hover:text-white"
                    onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(true))}
                >
                    <Icon name={copied ? 'check' : 'copy'} size={14} />
                    <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
                </Button>
            </div>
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
            {firstJob === 'succeeded' ? (
                <>
                    <Complete>Installation verified</Complete>
                    <Button asChild variant="brand" className="min-h-11">
                        <Link to="/">Go to dashboard</Link>
                    </Button>
                </>
            ) : (
                <Button variant="brand" className="h-auto min-h-11 whitespace-normal" onClick={() => onRun(runActions[firstJob].next)}>
                    {runActions[firstJob].label}
                </Button>
            )}
        </>
    );
}
