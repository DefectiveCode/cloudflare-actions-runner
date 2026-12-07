import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitHubLink } from '~/components/app/github-link';
import { SectionCard } from '~/components/app/section-card';
import { accessLevelNames, permissionRequestUrl, type AccessCheck, type AppAccess } from '~/lib/github-app';
import { appAccessQuery } from '~/lib/snapshot';

export const failingChecks = ({ checks }: AppAccess, only?: readonly string[]) =>
    checks.filter(({ key, state, optional }) => state !== 'ok' && (only ? only.includes(key) : !optional));

const levelName = (level: string) => accessLevelNames[level] ?? level;

const change = ({ kind, scope, name, needs }: AccessCheck): ReactNode => (
    <>
        Under <strong>{scope}</strong>,{' '}
        {kind === 'event' ? (
            <>
                tick <strong>{name.replace(/ events$/, '')}</strong>
            </>
        ) : (
            <>
                set <strong>{name}</strong> to <strong>{levelName(needs)}</strong>
            </>
        )}
        .
    </>
);

export function PermissionFix({ access, only }: { access: AppAccess; only?: readonly string[] }): ReactNode {
    const failing = failingChecks(access, only);
    if (!failing.length) return null;
    const requested = failing.filter(({ state }) => state === 'missing');
    return (
        <div data-permission-fix className="bg-warning-surface text-warning space-y-3 rounded-lg p-3 text-sm">
            <ul aria-label="Missing GitHub permissions" className="space-y-2">
                {failing.map((check) => (
                    <li key={check.key}>
                        <strong>{check.name}</strong>: {check.state === 'pending' ? 'waiting for you to accept' : 'not requested by the app'}. It has{' '}
                        <strong>{levelName(check.has)}</strong> and needs <strong>{levelName(check.needs)}</strong>. {check.reason}
                    </li>
                ))}
            </ul>
            <ol aria-label="How to fix it" className="list-decimal space-y-1.5 ps-5">
                {requested.length > 0 && (
                    <>
                        <li>
                            Open <GitHubLink href={access.permissionsUrl}>the app’s Permissions &amp; events page</GitHubLink>.
                        </li>
                        {requested.map((check) => (
                            <li key={check.key}>{change(check)}</li>
                        ))}
                        <li>
                            Select <strong>Save changes</strong> at the bottom of that page.
                        </li>
                    </>
                )}
                <li>
                    Open <GitHubLink href={permissionRequestUrl(access.installationUrl)}>the installation’s permission request</GitHubLink> and select{' '}
                    <strong>Accept new permissions</strong>.
                </li>
            </ol>
        </div>
    );
}

export function PermissionProblem({ only, card = false }: { only?: readonly string[]; card?: boolean }): ReactNode {
    const { data } = useQuery(appAccessQuery());
    if (!data || !failingChecks(data, only).length) return null;
    const fix = <PermissionFix access={data} only={only} />;
    return card ? <SectionCard title="GitHub App needs more access">{fix}</SectionCard> : fix;
}
