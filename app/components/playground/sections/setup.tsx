import { useState, type ReactNode } from 'react';
import { SectionCard } from '~/components/app/section-card';
import { SettingsHeader } from '~/components/app/settings-header';
import { SignOutOthers } from '~/components/app/sign-out-others';
import { TimezonePicker } from '~/components/app/timezone-picker';
import { ClaimInstallation } from '~/components/dashboard/claim-installation';
import { CreateAppForm } from '~/components/dashboard/create-app-form';
import { DemoRunner } from '~/components/dashboard/demo-run';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { OrganizationStatus, type OrganizationState } from '~/components/dashboard/organization-status';
import { EmailStep } from '~/components/dashboard/setup-steps';
import { SetupWizard } from '~/components/dashboard/setup-wizard';
import { UninstallDialog } from '~/components/dashboard/uninstall-dialog';
import { UninstallSteps } from '~/components/dashboard/uninstall-steps';
import { WorkflowBuilder } from '~/components/dashboard/workflow-builder';
import { EmailSetup, EmailSetupFlow } from '~/components/email/email-setup';
import { ReportSettings } from '~/components/email/report-settings';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Fixtures, githubLookups, Reveal, Specimen } from '~/components/playground/kit';
import type { Answers } from '~/lib/playground/client';
import { health, installation, limits } from '~/lib/playground/activity';
import { snapshot } from '~/lib/playground/run';
import { onboardingHealth } from '~/lib/onboarding';
import { limitsIntro } from '~/lib/limits';
import { unbroken } from '~/lib/playground/names';
import { demoRepositories, emailDone, emailLong, emailSaved, emailSettings, longApp, registeredApp } from '~/lib/playground/settings';
import type { EmailSettings } from '~/lib/email';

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
        'Step 2: choose repositories',
        { githubApp: 'registered', repositories: 0, limitsConfirmed: false, firstJob: 'none' },
        installation({ repositories: [] }),
        false,
    ],
    ['Step 3: runner limits', { githubApp: 'registered', repositories: 2, limitsConfirmed: false, firstJob: 'none' }, installation(), false],
    ['Step 4: run a test', { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'running' }, installation(), false],
    ['Step 4: verified', { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' }, installation(), false],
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

function EmailQuery({ value, children }: { value: EmailSettings | undefined | Error; children: (query: Query) => ReactNode }): ReactNode {
    return children({
        data: value instanceof Error ? undefined : value,
        error: value instanceof Error ? value : null,
        refetch: () => Promise.resolve() as never,
    });
}

type Query = Parameters<typeof EmailSetupFlow>[0]['query'];

function Panel({ children }: { children: ReactNode }): ReactNode {
    return (
        <Card className="max-w-2xl py-5">
            <CardContent className="space-y-4 px-4 sm:px-5">{children}</CardContent>
        </Card>
    );
}

export function SetupSection(): ReactNode {
    const [snapshots] = useState(() =>
        wizard.map(([title, onboarding, own, deleted]) => ({
            title,
            deleted,
            data: snapshot({ onboarding: { ...onboarding }, installation: own, health: health[onboardingHealth(onboarding)] }),
        }))
    );
    const base: Answers = [
        [['email-settings'], emailSettings()],
        [['demo-repositories'], demoRepositories],
    ];
    return (
        <>
            {snapshots.map(({ title, data, deleted }) => (
                <Specimen key={title} title={`Setup wizard, ${title}`}>
                    <Fixtures fallback={githubLookups} answers={[...base, [['app-deleted', data.installation.appSlug], deleted]]}>
                        <SetupWizard snapshot={data} />
                    </Fixtures>
                </Specimen>
            ))}
            {emailStates.map(([title, value]) => (
                <Specimen key={title} title={`Setup email step: ${title}`}>
                    <Fixtures>
                        <Panel>
                            <EmailQuery value={value}>{(query) => <EmailStep query={query} />}</EmailQuery>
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
                    <Fixtures>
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
                    ['not confirmed', emailSaved],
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
                            <LimitsForm limits={value} onSaved={() => {}}>
                                <Button type="submit" className="min-h-11">
                                    Save limits
                                </Button>
                            </LimitsForm>
                        </SectionCard>
                    </Fixtures>
                </Specimen>
            ))}
        </>
    );
}
