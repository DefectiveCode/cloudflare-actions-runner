import { useState, type ReactNode } from 'react';
import { AppPermissions } from '~/components/dashboard/app-permissions';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { GitHubAppSettings } from '~/components/dashboard/github-app-settings';
import { SystemHealth } from '~/components/dashboard/system-health';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { Notice, WarningCard } from '~/components/dashboard/notice';
import { ResetOwnerWarning } from '~/components/dashboard/reset-owner-warning';
import { SpendingBanner } from '~/components/dashboard/spending-banner';
import { UpdateBanner } from '~/components/dashboard/update-banner';
import { EmailFailures } from '~/components/email/email-failures';
import { Fixtures, Specimen } from '~/components/playground/kit';
import { health, installation, manyRepositories, spending, updates, versions } from '~/lib/playground/activity';
import { day, iso } from '~/lib/playground/names';
import { access, emailDone, emailSettings, longApp, registeredApp, sendFailures } from '~/lib/playground/settings';
import { problemRecords, job } from '~/lib/playground/jobs';
import { snapshot } from '~/lib/playground/run';
import { releaseLimits } from '~/lib/limits';
import type { Snapshot } from '~/lib/activity';
import type { EmailSettings, SendFailure } from '~/lib/email';
import type { AppAccess } from '~/lib/github-app';
import type { SystemHealthData } from '~/lib/system-health';

export function NoticesSection(): ReactNode {
    return (
        <>
            <Specimen title="Spending at 80%">
                <SpendingBanner spending={spending(20)} />
            </Specimen>
            <Specimen title="Spending cap reached">
                <SpendingBanner spending={spending(25.01)} />
            </Specimen>
            <Specimen title="Spending, huge amounts">
                <SpendingBanner spending={spending(9_876_543.21, 10_000_000)} />
            </Specimen>
            {updates.map((update) => (
                <Specimen key={update.latest} title={`Update available: ${update.repository ? 'with repository' : 'long version, no repository'}`}>
                    <UpdateBanner {...update} />
                </Specimen>
            ))}
            <Specimen title="Owner reset still set">
                <ResetOwnerWarning />
            </Specimen>
            <Specimen title="Plain notice and warning">
                <Notice>
                    <p>A short notice.</p>
                </Notice>
                <WarningCard role="status">{'A long warning that wraps across several lines on a phone. '.repeat(5)}</WarningCard>
            </Specimen>
        </>
    );
}

const verifiedSnapshot = (changes: Partial<Snapshot> = {}) => snapshot({ health: health.verified, launches: [], ...changes });

const queuedJob = (age: number) =>
    job({ status: 'queued', conclusion: null, startedAt: null, completedAt: null, runnerId: null, runnerName: null, createdAt: iso(age) });

type Scenario = {
    snapshot: Snapshot;
    access?: AppAccess;
    failures?: readonly SendFailure[];
    email?: EmailSettings;
    system?: SystemHealthData;
};

const systemHealthStates: readonly (readonly [string, Scenario])[] = [
    ['everything up to date and working', { snapshot: verifiedSnapshot() }],
    [
        'everything wrong at once',
        {
            snapshot: verifiedSnapshot({
                installation: installation({ update: updates[0], runnerSupport: versions[5][1].runnerSupport }),
                launches: problemRecords().launches,
                spending: spending(26),
                limits: { ...releaseLimits, concurrent: 2 },
                liveRunners: [
                    { launchId: 'a', label: 'cloudflare=1/runner=basic', state: 'running' },
                    { launchId: 'b', label: 'cloudflare=2/runner=basic', state: 'running' },
                ],
                jobs: [queuedJob(1800), queuedJob(300)],
            }),
            access: access.appWithoutActionsWrite,
            failures: sendFailures,
            system: { failedDeliveries: 3, lastEmailSentAt: iso(3 * day) },
        },
    ],
    ['product update available', { snapshot: verifiedSnapshot({ installation: installation({ update: updates[0] }) }) }],
    ['runner version behind', { snapshot: verifiedSnapshot({ installation: versions[2][1] }) }],
    ['runner version no longer supported', { snapshot: verifiedSnapshot({ installation: versions[5][1] }) }],
    ['download failed', { snapshot: verifiedSnapshot({ installation: versions[4][1] }) }],
    ['permission missing', { snapshot: verifiedSnapshot(), access: access.appWithoutActionsWrite }],
    ['webhook deliveries failed', { snapshot: verifiedSnapshot(), system: { failedDeliveries: 1, lastEmailSentAt: null } }],
    ['email problems', { snapshot: verifiedSnapshot(), failures: sendFailures }],
    ['email not configured', { snapshot: verifiedSnapshot(), email: emailSettings() }],
    ['runner problems in the last 24 hours', { snapshot: verifiedSnapshot({ launches: problemRecords().launches }) }],
    ['spending at 80 percent', { snapshot: verifiedSnapshot({ spending: spending(20) }) }],
    ['spending cap reached, runners held', { snapshot: verifiedSnapshot({ spending: spending(25.5) }) }],
    [
        'at capacity with jobs waiting',
        {
            snapshot: verifiedSnapshot({
                limits: { ...releaseLimits, concurrent: 1 },
                liveRunners: [{ launchId: 'a', label: 'cloudflare=1/runner=basic', state: 'running' }],
                jobs: [queuedJob(1800), queuedJob(300)],
            }),
        },
    ],
    [
        'needs setup, nothing installed',
        {
            snapshot: snapshot({ health: health.needs_setup, installation: installation({ repositories: [], runnerSupport: null }) }),
            access: undefined,
        },
    ],
    [
        'five repositories, no button',
        {
            snapshot: verifiedSnapshot({
                installation: installation({ repositories: ['acme/api', 'acme/web', 'acme/docs', 'acme/infra', 'acme/mobile'] }),
            }),
        },
    ],
    ['forty repositories', { snapshot: verifiedSnapshot({ installation: manyRepositories }) }],
];

export function HealthSection(): ReactNode {
    const [at] = useState(() => iso());
    return (
        <>
            {Object.entries(health).map(([title, value]) => (
                <Specimen key={title} title={`Strip: ${title.replace('_', ' ')}`}>
                    <HealthStrip health={value} installation={installation()} snapshotAt={at} />
                </Specimen>
            ))}
            {versions.map(([title, value]) => (
                <Specimen key={title} title={`Runner version: ${title}`}>
                    <HealthStrip health={health.verified} installation={value} snapshotAt={at} />
                </Specimen>
            ))}
            <Specimen title="Strip: long version, many repositories">
                <HealthStrip health={health.verified} installation={manyRepositories} snapshotAt={at} />
            </Specimen>
            {systemHealthStates.map(([title, scenario]) => (
                <Specimen key={title} title={`System health: ${title}`}>
                    <Fixtures
                        answers={[
                            [['app-access'], scenario.access ?? access.ok],
                            [['email-failures'], scenario.failures ?? []],
                            [['email-settings'], scenario.email ?? emailDone],
                            [['system-health'], scenario.system ?? { failedDeliveries: 0, lastEmailSentAt: iso(3 * day) }],
                        ]}
                    >
                        <div className="space-y-4 sm:space-y-5">
                            <SystemHealth snapshot={scenario.snapshot} />
                        </div>
                    </Fixtures>
                </Specimen>
            ))}
            {(
                [
                    ['all granted', access.ok],
                    ['pending acceptance', access.pending],
                    ['missing', access.missing],
                    ['Actions write not requested by the app', access.appWithoutActionsWrite],
                    ['loading', undefined],
                    ['error', new Error('Resource not accessible by integration')],
                ] as const
            ).map(([title, value]) => (
                <Specimen key={title} title={`App permissions: ${title}`}>
                    <Fixtures answers={[[['app-access'], value]]}>
                        <AppPermissions />
                    </Fixtures>
                </Specimen>
            ))}
            {(
                [
                    ['Dashboard banner: Actions write not requested', undefined, access.appWithoutActionsWrite],
                    ['Dashboard banner: waiting to be accepted', undefined, access.pending],
                    ['Run page: workflow file refused', ['contents'], access.missing],
                ] as const
            ).map(([title, only, value]) => (
                <Specimen key={title} title={title}>
                    <Fixtures answers={[[['app-access'], value]]}>
                        <PermissionProblem card={!only} only={only} />
                    </Fixtures>
                </Specimen>
            ))}
            {[registeredApp, longApp].map((app) => (
                <Specimen key={app.app.slug} title={`GitHub App settings: ${app.app.owner.length > 20 ? 'long names' : 'typical'}`}>
                    <Fixtures
                        answers={[
                            [['registered-app'], app],
                            [['app-access'], access.ok],
                        ]}
                    >
                        <GitHubAppSettings />
                    </Fixtures>
                </Specimen>
            ))}
            <Specimen title="Email problems">
                <Fixtures answers={[[['email-failures'], sendFailures]]}>
                    <EmailFailures />
                </Fixtures>
            </Specimen>
        </>
    );
}
