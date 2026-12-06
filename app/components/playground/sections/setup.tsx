import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { emailSettingsQuery } from '~/lib/email-actions';
import { SectionCard } from '~/components/app/section-card';
import { SettingsHeader } from '~/components/app/settings-header';
import { SignOutOthers } from '~/components/app/sign-out-others';
import { TimezonePicker } from '~/components/app/timezone-picker';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { CreateAppForm } from '~/components/dashboard/create-app-form';
import { DemoProgress } from '~/components/dashboard/demo-progress';
import { DemoRunner, Missing, Refused } from '~/components/dashboard/demo-run';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { OrganizationStatus, type OrganizationState } from '~/components/dashboard/organization-status';
import { EmailStep, TeamStep } from '~/components/dashboard/setup-steps';
import { SetupWizard } from '~/components/dashboard/setup-wizard';
import { UninstallDialog } from '~/components/dashboard/uninstall-dialog';
import { UninstallSteps } from '~/components/dashboard/uninstall-steps';
import { WorkflowBuilder } from '~/components/dashboard/workflow-builder';
import { EmailSetup } from '~/components/email/email-setup';
import { ReportSettings } from '~/components/email/report-settings';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Fixtures, githubLookups, Reveal, Specimen } from '~/components/playground/kit';
import type { Answers } from '~/lib/playground/client';
import { health, installation, limits } from '~/lib/playground/activity';
import { graphJob, panelJobs, runGraph, snapshot } from '~/lib/playground/run';
import { liveKeys } from '~/lib/live/keys';
import { onboardingHealth } from '~/lib/onboarding';
import { limitsIntro } from '~/lib/limits';
import { unbroken } from '~/lib/playground/names';
import {
    access,
    demoRepositories,
    invites,
    members,
    emailDone,
    emailLong,
    emailSaved,
    emailWaiting,
    emailSettings,
    longApp,
    registeredApp,
    signIns,
    teamOf,
} from '~/lib/playground/settings';
import type { EmailSettings } from '~/lib/email';
import type { AppAccess } from '~/lib/github-app';

const wizard = [
    [
        'Step 1: nothing yet',
        { githubApp: 'none', repositories: 0, limitsConfirmed: false, firstJob: 'none' },
        installation({ organization: '', appSlug: null, repositories: [] }),
        false,
    ],
    [
        'Step 1: app deleted on GitHub',
        { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
        installation(),
        true,
    ],
    [
        'Step 1: Actions permission missing',
        { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'none' },
        installation(),
        false,
        access.appWithoutActionsWrite,
    ],
    [
        'Step 1: permissions waiting to be accepted',
        { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'none' },
        installation(),
        false,
        access.pending,
    ],
    [
        'Step 2: choose repositories',
        { githubApp: 'registered', repositories: 0, limitsConfirmed: false, firstJob: 'none' },
        installation({ repositories: [] }),
        false,
    ],
    ['Step 3: runner limits', { githubApp: 'registered', repositories: 2, limitsConfirmed: false, firstJob: 'none' }, installation(), false],
    ['Step 4: run a test', { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'running' }, installation(), false],
    [
        'Setup complete: status view',
        { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
        installation(),
        false,
    ],
    [
        'Setup complete: Actions permission missing',
        { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
        installation(),
        false,
        access.appWithoutActionsWrite,
    ],
] as const satisfies readonly (readonly [string, object, object, boolean, AppAccess?])[];

const demoRun = { state: 'started', repoId: 1, runId: 900, url: 'https://github.com/acme/widgets/actions/runs/900' } as const;

const inlineDemos = [
    ['waiting for GitHub to report its first job', undefined],
    ['running, with an estimate', runGraph({ status: 'in_progress', conclusion: null }, { unplaced: [panelJobs.running, panelJobs.queued] })],
    ['succeeded', runGraph({}, { unplaced: [graphJob(1, { name: 'first' }), graphJob(2, { name: 'second' })] })],
    [
        'failed',
        runGraph(
            { conclusion: 'failure' },
            { unplaced: [graphJob(1, { name: 'first', conclusion: 'failure' }), graphJob(2, { name: 'second', conclusion: 'skipped' })] }
        ),
    ],
] as const;

const demoStates = [
    ['one repository', demoRepositories.slice(0, 1)],
    ['several repositories', demoRepositories],
    ['demo workflow missing', []],
    ['loading', undefined],
    ['error', new Error('Install the GitHub App on a repository first.')],
] as const;

const emailStates: readonly (readonly [string, EmailSettings | undefined | Error])[] = [
    ['not set up', emailSettings()],
    ['saved, waiting for a test', emailSaved],
    ['done', emailDone],
    ['very long domain and address', emailLong],
    ['loading', undefined],
    ['error', new Error('Email settings could not be read.')],
];

function EmailStepFixture(): ReactNode {
    return <EmailStep query={useQuery(emailSettingsQuery())} onContinue={() => {}} />;
}

function Panel({ children }: { children: ReactNode }): ReactNode {
    return (
        <Card className="max-w-2xl">
            <CardContent className="space-y-4">{children}</CardContent>
        </Card>
    );
}

export function SetupSection(): ReactNode {
    const [snapshots] = useState(() =>
        wizard.map(([title, onboarding, own, deleted, granted = access.ok]) => ({
            title,
            deleted,
            granted,
            data: snapshot({ onboarding: { ...onboarding }, installation: own, health: health[onboardingHealth(onboarding)] }),
        }))
    );
    const [completed] = useState(() =>
        snapshot({
            onboarding: { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
            installation: installation(),
            health: health.verified,
        })
    );
    const base: Answers = [
        [['email-settings'], emailSettings()],
        [['demo-repositories'], demoRepositories],
        [['team'], teamOf(signIns.off, members.slice(0, 1))],
        [['registered-app'], registeredApp],
    ];
    return (
        <>
            {snapshots.map(({ title, data, deleted, granted }) => (
                <Specimen key={title} title={`Setup wizard, ${title}`}>
                    <Fixtures
                        fallback={githubLookups}
                        answers={[...base, [['app-deleted', data.installation.appSlug], deleted], [['app-access'], granted]]}
                    >
                        <SetupWizard snapshot={data} />
                    </Fixtures>
                </Specimen>
            ))}
            {emailStates.map(([title, value]) => (
                <Specimen key={title} title={`Setup email step: ${title}`}>
                    <Fixtures answers={[[['email-settings'], value]]}>
                        <Panel>
                            <EmailStepFixture />
                        </Panel>
                    </Fixtures>
                </Specimen>
            ))}
            <Specimen title="Setup complete: team invited and email on">
                <Fixtures
                    answers={[
                        ...base,
                        [['team'], teamOf(signIns.viewer, members, invites)],
                        [['email-settings'], emailDone],
                        [['app-deleted', completed.installation.appSlug], false],
                        [['app-access'], access.ok],
                    ]}
                >
                    <SetupWizard snapshot={completed} />
                </Fixtures>
            </Specimen>
            {(
                [
                    ['only you, organization sign-in off', teamOf(signIns.off, members.slice(0, 1)), access.ok],
                    ['members and pending invites, sign-in as Viewer', teamOf(signIns.viewer, members, invites), access.ok],
                    ['sign-in as Admin', teamOf(signIns.admin, members.slice(0, 1)), access.ok],
                    ['Members permission missing', teamOf(signIns.off, members.slice(0, 1)), access.appWithoutMembers],
                    ['personal account: no organization setting', teamOf(signIns.personal, members.slice(0, 1)), access.ok],
                ] as const
            ).map(([title, team, granted]) => (
                <Specimen key={title} title={`Setup invite step: ${title}`}>
                    <Fixtures
                        answers={[
                            [['team'], team],
                            [['app-access'], granted],
                            [['registered-app'], registeredApp],
                        ]}
                    >
                        <Panel>
                            <TeamStep done={team.members.length > 1} onContinue={() => {}} />
                        </Panel>
                    </Fixtures>
                </Specimen>
            ))}
            {inlineDemos.map(([title, graph]) => (
                <Specimen key={title} title={`Demo run inline: ${title}`} note="Stays on the step; Open run and View on GitHub open new tabs.">
                    <Fixtures answers={[[liveKeys.runGraphFor(demoRun.repoId, demoRun.runId), graph]]}>
                        <Panel>
                            <DemoProgress run={demoRun} onAgain={() => {}} />
                        </Panel>
                    </Fixtures>
                </Specimen>
            ))}
            {demoStates.map(([title, value]) => (
                <Specimen key={title} title={`Demo run: ${title}`} note="Run the demo shows the playground refusal as its error state.">
                    <Fixtures answers={[[['demo-repositories'], value]]}>
                        <Panel>
                            <DemoRunner />
                        </Panel>
                    </Fixtures>
                </Specimen>
            ))}
            {(
                [
                    ['workflow missing on the default branch', <Missing repository="acme/widgets" />],
                    ['workflow missing in every repository', <Missing />],
                    ['Actions permission not requested by the app', <Refused access={access.appWithoutActionsWrite} />],
                    ['Actions permission waiting to be accepted', <Refused access={access.pending} />],
                    ['Actions permission already granted', <Refused access={access.ok} />],
                ] as const
            ).map(([title, outcome]) => (
                <Specimen key={title} title={`Demo run refused: ${title}`}>
                    <Panel>{outcome}</Panel>
                </Specimen>
            ))}
            <Specimen title="Create GitHub App" note="Organization lookups are fixtures: type acme, a user name or anything else.">
                <Fixtures fallback={githubLookups}>
                    <Panel>
                        <CreateAppForm organization="acme" label="Create GitHub App" />
                    </Panel>
                </Fixtures>
            </Specimen>
            <Specimen title="Organization lookup states">
                <Panel>
                    {organizations.map((state, index) => (
                        <OrganizationStatus key={index} {...state} />
                    ))}
                </Panel>
            </Specimen>
            {(
                [
                    ['not claimed, setup code', null],
                    ['claimed, create the app', { github: false }],
                    ['app exists, sign in', { github: true }],
                ] as const
            ).map(([title, claim]) => (
                <Specimen key={title} title={`Claim: ${title}`}>
                    <Fixtures fallback={githubLookups}>
                        <div className="rounded-xl border">
                            <ClaimInstallation claim={claim} failure={claim?.github ? 'GitHub sign-in was canceled.' : undefined} />
                        </div>
                    </Fixtures>
                </Specimen>
            ))}
            <Specimen title="Workflow builder">
                <Panel>
                    <WorkflowBuilder />
                </Panel>
            </Specimen>
            <Specimen title="Uninstall dialog" note="Confirming shows the failure state; nothing is sent.">
                <Fixtures>
                    <UninstallDialog onUninstalled={() => {}} />
                </Fixtures>
            </Specimen>
            {[registeredApp, longApp, { app: null }].map((app, index) => (
                <Specimen key={index} title={`Uninstall steps: ${['organization app', 'long personal app', 'no app'][index]}`}>
                    <Reveal label="steps">
                        <UninstallSteps {...app} />
                    </Reveal>
                </Specimen>
            ))}
        </>
    );
}

const organizations: readonly OrganizationState[] = [
    { login: 'acme', checking: true, error: null },
    { login: 'acme', checking: false, error: null, result: { state: 'found', login: 'acme', name: 'Acme Inc', avatar: '/defective-code-mark.png' } },
    { login: 'octocat', checking: false, error: null, result: { state: 'user' } },
    { login: 'nobody', checking: false, error: null, result: { state: 'missing' } },
    { login: 'not a login', checking: false, error: null },
    { login: 'acme', checking: false, error: new Error('GitHub is limiting lookups from your network. Try again later.') },
];

export function SettingsSection(): ReactNode {
    const [zone, setZone] = useState('America/Chicago');
    return (
        <>
            <Specimen title="Settings tabs">
                <SettingsHeader />
            </Specimen>
            {emailStates.map(([title, value]) => (
                <Specimen key={title} title={`Email setup card: ${title}`} note="Save sender and Send test email show the playground refusal.">
                    <Fixtures answers={[[['email-settings'], value]]}>
                        <Reveal label="card">
                            <EmailSetup />
                        </Reveal>
                    </Fixtures>
                </Specimen>
            ))}
            {(
                [
                    ['no address yet', emailSettings()],
                    ['not confirmed, email off', emailSaved],
                    ['waiting for confirmation', emailWaiting],
                    ['confirmed, with subscriptions', emailDone],
                    ['long address', emailLong],
                ] as const
            ).map(([title, value]) => (
                <Specimen key={title} title={`Email reports: ${title}`}>
                    <Fixtures answers={[[['email-settings'], value]]}>
                        <ReportSettings />
                    </Fixtures>
                </Specimen>
            ))}
            <Specimen title="Time zone and sessions">
                <Fixtures>
                    <SectionCard title="Time zone">
                        <TimezonePicker value={zone} disabled={false} onChange={setZone} />
                        <TimezonePicker value={`America/Argentina/ComodRivadavia ${unbroken}`} disabled onChange={setZone} />
                        <SignOutOthers />
                    </SectionCard>
                </Fixtures>
            </Specimen>
            {(
                [
                    ['defaults', limits],
                    ['huge values, forks and a cap', { ...limits, concurrent: 1_000_000_000, lifetime: 999_999_999, forks: true, spendingCap: 0.01 }],
                ] as const
            ).map(([title, value]) => (
                <Specimen key={title} title={`Settings → Limits: ${title}`}>
                    <Fixtures>
                        <SectionCard title="Runner limits">
                            <p className="text-muted-foreground text-sm">{limitsIntro}</p>
                            <LimitsForm limits={value} onSaved={() => {}} submitLabel="Save limits" />
                        </SectionCard>
                    </Fixtures>
                </Specimen>
            ))}
        </>
    );
}
