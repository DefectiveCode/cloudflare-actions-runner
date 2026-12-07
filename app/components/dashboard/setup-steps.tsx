import type { ReactNode } from 'react';
import { RepositoryLink } from '~/components/app/github-link';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { PermissionCheck } from '~/components/dashboard/app-permissions';
import { CreateAppForm } from '~/components/dashboard/create-app-form';
import { DemoRunner } from '~/components/dashboard/demo-run';
import { External } from '~/components/dashboard/external';
import { WorkflowBuilder } from '~/components/dashboard/workflow-builder';
import { Help } from '~/components/dashboard/job-field';
import { EmailSetupFlow, type EmailSettingsQuery } from '~/components/email/email-setup';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { MemberSignIn } from '~/components/dashboard/member-sign-in';
import { InviteForm, Invites, Members } from '~/components/dashboard/team';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { appEvents, appInstallUrl, appPermissions } from '~/lib/github-app';
import { registeredAppQuery } from '~/lib/auth';
import { useNotifiedMutation } from '~/lib/notify';
import { useRedirectLatch } from '~/lib/use-redirect-latch';
import { startInstallation } from '~/lib/snapshot';
import { teamQuery } from '~/lib/team-actions';
import type { Installation } from '~/lib/activity';
import { forks, limitsIntro, type Limits } from '~/lib/limits';
import type { Onboarding } from '~/lib/onboarding';
import { pages } from '~/lib/pages';
import { quantity } from '~/lib/format';

const details: Record<string, string> = {
    Administration: 'A one-time runner accepts a single job and is then removed from the repository.',
    'Workflow job events': 'GitHub calls this the workflow_job webhook.',
};

const grants = [
    ...appPermissions.map(({ name, access, reason }) => ({ name, access, reason })),
    ...appEvents.map(({ name, reason }) => ({ name, access: 'subscribed', reason })),
];

function Complete({ children }: { children: ReactNode }): ReactNode {
    return (
        <p className="bg-success-surface text-success flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
            <Icon name="check" size={14} className="shrink-0" />
            {children}
        </p>
    );
}

function RequestedPermissions(): ReactNode {
    return (
        <ul aria-label="Requested permissions and events" className="divide-y rounded-lg border">
            {grants.map(({ name, access, reason }) => (
                <li key={name} className="flex min-h-11 items-center justify-between gap-3 py-2 ps-3 pe-2">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                        {name}
                        <span className="text-muted-foreground text-xs font-normal capitalize">{access}</span>
                    </p>
                    <Help field={name}>
                        {reason}
                        {details[name] && <span className="mt-1.5 block">{details[name]}</span>}
                    </Help>
                </li>
            ))}
        </ul>
    );
}

export function GitHubStep({
    organization,
    registered,
    done,
    deleted,
    onContinue,
}: {
    organization: string;
    registered: boolean;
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
            {registered ? <PermissionCheck fallback={<RequestedPermissions />} /> : <RequestedPermissions />}
            {done ? (
                <>
                    <Complete>GitHub App created</Complete>
                    <Button className="min-h-11" onClick={onContinue}>
                        Continue
                    </Button>
                </>
            ) : registered ? (
                <p role="status" className="text-sm">
                    This step is complete once GitHub shows every permission above as OK.
                </p>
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
    const [redirecting, latch] = useRedirectLatch();
    const start = useServerFn(startInstallation);
    const mutation = useNotifiedMutation({
        mutationFn: () => start(),
        onSuccess: (url) => {
            latch();
            location.assign(url);
        },
        inlineError: true,
    });
    return (
        <div className="space-y-2">
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
            <Button
                variant="brand"
                className="min-h-11"
                pending={mutation.isPending || redirecting}
                pendingText="Redirecting…"
                onClick={() => mutation.mutate()}
            >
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
                    <div>
                        <ul aria-label="Selected repositories" className="divide-y rounded-lg border font-mono text-sm">
                            {installation.repositories.map((repository) => (
                                <li key={repository} className="px-3 py-2.5 wrap-anywhere">
                                    <RepositoryLink repository={repository} />
                                </li>
                            ))}
                        </ul>
                        <External href={appInstallUrl(installation.appSlug!)}>Change on GitHub</External>
                    </div>
                    <Button className="min-h-11" onClick={onContinue}>
                        Continue
                    </Button>
                </>
            ) : (
                <InstallButton />
            )}
            <p className="text-muted-foreground border-t pt-4 text-xs">
                Jobs from forked pull requests get no runner unless you allow them under{' '}
                <Link to={pages.limits.to} hash={`limit-${forks.name}`} className="underline underline-offset-4">
                    runner limits
                </Link>
                . Contributor approval stays in GitHub, under each repository's Settings → Actions → General.
            </p>
        </>
    );
}

export function LimitsStep({ limits, onSaved }: { limits: Limits; onSaved: () => void }): ReactNode {
    return (
        <>
            <p className="text-sm">{limitsIntro}</p>
            <LimitsForm limits={limits} onSaved={onSaved} submitLabel="Save and continue" variant="brand" />
        </>
    );
}

export function TeamStep({ done, onContinue }: { done: boolean; onContinue: () => void }): ReactNode {
    const { data: team } = useQuery(teamQuery());
    const { data: registered } = useQuery(registeredAppQuery());
    return (
        <>
            <p className="text-sm">
                Everyone signs in with GitHub. Invite teammates now, or skip this and do it later under Settings → Team. You can always invite more
                people later.
            </p>
            {team?.signIn.available && (
                <section aria-label="Sign in without an invite" className="space-y-3">
                    <h3 className="text-sm font-semibold">Sign in without an invite</h3>
                    <MemberSignIn signIn={team.signIn} />
                </section>
            )}
            {registered && <InviteForm app={registered.app} />}
            {team && (
                <section aria-label="Team so far" className="space-y-3">
                    <h3 className="text-sm font-semibold">Team so far</h3>
                    <Members members={team.members} />
                    {team.invites.length > 0 && (
                        <>
                            <h3 className="text-sm font-semibold">Pending invites</h3>
                            <Invites invites={team.invites} />
                        </>
                    )}
                </section>
            )}
            <div className="flex flex-wrap gap-2">
                {done && (
                    <Button variant="brand" className="min-h-11" onClick={onContinue}>
                        Continue
                    </Button>
                )}
                <Button variant="outline" className="min-h-11" onClick={onContinue}>
                    Skip for now
                </Button>
            </div>
        </>
    );
}

export function EmailStep({ query, onContinue }: { query: EmailSettingsQuery; onContinue: () => void }): ReactNode {
    return (
        <>
            <p className="text-sm">
                Get weekly or daily reports on your runners by email, sent from your own Cloudflare account. Skip it now and set it up under Settings
                → Installation whenever you like.
            </p>
            {query.data?.enabled ? (
                <>
                    <Complete>Email is on</Complete>
                    <Button variant="brand" className="min-h-11" onClick={onContinue}>
                        Continue
                    </Button>
                </>
            ) : (
                <Button variant="outline" className="min-h-11" onClick={onContinue}>
                    Skip for now
                </Button>
            )}
            <EmailSetupFlow query={query} recipient />
        </>
    );
}

export function TestStep({ firstJob }: { firstJob: Onboarding['firstJob'] }): ReactNode {
    return (
        <>
            <p className="text-sm">
                Run the demo, or pick a size and add the workflow to a repository yourself. This step completes when a job succeeds.
                <Help field="runs-on">The workflow setting that tells GitHub which runner a job needs.</Help>
            </p>
            <DemoRunner />
            <WorkflowBuilder />
            {firstJob === 'succeeded' && (
                <>
                    <Complete>Installation verified</Complete>
                    <Button asChild variant="brand" className="min-h-11 self-start">
                        <Link to="/">Go to dashboard</Link>
                    </Button>
                </>
            )}
        </>
    );
}
