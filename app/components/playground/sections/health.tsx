import { useState, type ReactNode } from 'react';
import { AppPermissions } from '~/components/dashboard/app-permissions';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { GitHubAppSettings } from '~/components/dashboard/github-app-settings';
import { HealthDetails } from '~/components/dashboard/health-details';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { Notice, WarningCard } from '~/components/dashboard/notice';
import { ResetOwnerWarning } from '~/components/dashboard/reset-owner-warning';
import { SpendingBanner } from '~/components/dashboard/spending-banner';
import { UpdateBanner } from '~/components/dashboard/update-banner';
import { EmailFailures } from '~/components/email/email-failures';
import { Fixtures, Specimen } from '~/components/playground/kit';
import { health, installation, manyRepositories, spending, updates, versions } from '~/lib/playground/activity';
import { iso } from '~/lib/playground/names';
import { access, longApp, registeredApp, sendFailures } from '~/lib/playground/settings';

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
            <Specimen title="Health page: needs setup">
                <HealthDetails health={health.needs_setup} installation={installation({ repositories: [], runnerSupport: null })} snapshotAt={at} />
            </Specimen>
            <Specimen title="Health page: download failed">
                <HealthDetails health={health.verified} installation={versions[4][1]} snapshotAt={at} />
            </Specimen>
            <Specimen title="Health page: no longer supported">
                <HealthDetails health={health.connected} installation={versions[5][1]} snapshotAt={at} />
            </Specimen>
            <Specimen title="Health page: forty repositories">
                <HealthDetails health={health.verified} installation={manyRepositories} snapshotAt={at} />
            </Specimen>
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
