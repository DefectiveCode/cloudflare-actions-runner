import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { External } from '~/components/dashboard/external';
import { DemoRunner } from '~/components/dashboard/demo-run';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { appInstallUrl } from '~/lib/github-app';
import { quantity } from '~/lib/format';
import { pages } from '~/lib/pages';
import { roleNames, type Team } from '~/lib/team';
import type { EmailSettings } from '~/lib/email';
import type { Installation } from '~/lib/activity';
import type { Limits } from '~/lib/limits';
import type { Onboarding } from '~/lib/onboarding';

type SetupStatusProps = {
    installation: Installation;
    limits: Limits;
    onboarding: Onboarding;
    team: Team | undefined;
    email: EmailSettings | undefined;
};

type RowProps = {
    title: string;
    state: 'done' | 'attention' | 'optional';
    detail: ReactNode;
    action: ReactNode;
    children?: ReactNode;
};

const marks = {
    done: { icon: 'check', tone: 'bg-success-surface text-success', label: 'Done' },
    attention: { icon: 'triangle-exclamation', tone: 'bg-warning-surface text-warning', label: 'Needs attention' },
    optional: { icon: 'minus', tone: 'bg-muted text-muted-foreground', label: 'Not set up, optional' },
} as const;

function Row({ title, state, detail, action, children }: RowProps): ReactNode {
    const { icon, tone, label } = marks[state];
    return (
        <li data-state={state} className="space-y-3 py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full ${tone}`}>
                    <Icon name={icon} size={12} />
                </span>
                <div className="min-w-0 flex-1 basis-56">
                    <h3 className="text-sm font-semibold">
                        {title}
                        <span className="sr-only">: {label}</span>
                    </h3>
                    <p className="text-muted-foreground text-sm wrap-anywhere">{detail}</p>
                </div>
                {action}
            </div>
            {children}
        </li>
    );
}

const go = (to: string, label: string) => (
    <Button asChild variant="outline" className="min-h-11">
        <Link to={to}>{label}</Link>
    </Button>
);

export function SetupStatus({ installation, limits, onboarding, team, email }: SetupStatusProps): ReactNode {
    const [rerunning, setRerunning] = useState(false);
    const registered = onboarding.githubApp === 'registered';
    const permissions = onboarding.permissions ?? 'ok';
    const orgSignIn = team?.signIn.available
        ? team.signIn.enabled
            ? `Org members can sign in as ${roleNames[team.signIn.role]}`
            : 'Invite only'
        : undefined;
    return (
        <Card role="region" aria-labelledby="setup-status-title">
            <CardHeader>
                <CardTitle className="section-title">
                    <h2 id="setup-status-title">Setup status</h2>
                </CardTitle>
                <p className="text-muted-foreground text-sm">Setup is complete. Change any part of it from here.</p>
            </CardHeader>
            <CardContent>
                <ul aria-label="Setup steps" className="divide-y">
                    <Row
                        title="GitHub connection and permissions"
                        state={!registered || permissions === 'missing' ? 'attention' : permissions === 'unknown' ? 'optional' : 'done'}
                        detail={
                            registered
                                ? permissions === 'missing'
                                    ? 'The GitHub App is missing a permission it needs.'
                                    : permissions === 'unknown'
                                      ? 'Checking the GitHub App’s permissions…'
                                      : 'The GitHub App is connected and has every permission it needs.'
                                : 'No GitHub App is connected.'
                        }
                        action={go(pages.installation.to, 'Installation settings')}
                    >
                        <PermissionProblem />
                    </Row>
                    <Row
                        title="Repositories"
                        state={onboarding.repositories > 0 ? 'done' : 'attention'}
                        detail={
                            onboarding.repositories > 0
                                ? `The app can run jobs for ${quantity(installation.repositories.length, 'repository', 'repositories')}.`
                                : 'The app is not installed on any repository.'
                        }
                        action={installation.appSlug && <External href={appInstallUrl(installation.appSlug)}>Change on GitHub</External>}
                    />
                    <Row
                        title="Runner limits"
                        state={onboarding.limitsConfirmed ? 'done' : 'attention'}
                        detail={`Up to ${quantity(limits.concurrent, 'runner')} at once, each for at most ${quantity(limits.lifetime, 'minute')}.`}
                        action={go(pages.limits.to, 'Edit limits')}
                    />
                    <Row
                        title="Team"
                        state={onboarding.teamInvited ? 'done' : 'optional'}
                        detail={
                            team
                                ? [
                                      orgSignIn,
                                      `${quantity(team.members.length, 'member')}${team.invites.length ? `, ${quantity(team.invites.length, 'pending invite')}` : ''}`,
                                  ]
                                      .filter(Boolean)
                                      .join(' · ') + '.'
                                : 'Loading the team…'
                        }
                        action={go(pages.team.to, 'Manage team')}
                    />
                    <Row
                        title="Email reports"
                        state={email?.enabled ? 'done' : 'optional'}
                        detail={email?.enabled ? 'Email is on.' : 'Email is off. Weekly and daily reports are not sent.'}
                        action={go(pages.installation.to, 'Email settings')}
                    />
                    <Row
                        title="Test run"
                        state={onboarding.firstJob === 'succeeded' ? 'done' : 'attention'}
                        detail={onboarding.firstJob === 'succeeded' ? 'A job has completed on a Cloudflare runner.' : 'No job has completed yet.'}
                        action={
                            <Button variant="outline" className="min-h-11" aria-expanded={rerunning} onClick={() => setRerunning(!rerunning)}>
                                {rerunning ? 'Hide the demo' : 'Run the demo again'}
                            </Button>
                        }
                    >
                        {rerunning && <DemoRunner />}
                    </Row>
                </ul>
            </CardContent>
        </Card>
    );
}
