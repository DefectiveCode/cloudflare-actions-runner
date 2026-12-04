import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitHubLink } from '~/components/app/github-link';
import { SectionCard } from '~/components/app/section-card';
import { Badge } from '~/components/ui/badge';
import { Skeleton } from '~/components/ui/skeleton';
import { appEvents, appPermissions, type AccessState } from '~/lib/github-app';
import { appAccessQuery } from '~/lib/snapshot';
import { cn } from '~/lib/utils';

const states: Record<AccessState, { label: string; tone: string }> = {
    ok: { label: 'OK', tone: 'bg-success-surface text-success' },
    pending: { label: 'Pending acceptance', tone: 'bg-warning-surface text-warning' },
    missing: { label: 'Missing', tone: 'bg-danger-surface text-destructive' },
};

export function AppPermissions(): ReactNode {
    const { data, error } = useQuery(appAccessQuery());
    if (data === null) return null;
    const found = (state: AccessState) => data?.checks.some((check) => check.state === state);
    return (
        <SectionCard title="GitHub App permissions">
            {error ? (
                <p role="status" className="text-destructive text-sm wrap-anywhere">
                    GitHub could not be checked: {error.message}
                </p>
            ) : (
                <ul aria-label="Permissions and events" className="divide-y rounded-lg border">
                    {data
                        ? data.checks.map(({ name, needs, state }) => (
                              <li key={name} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                                  <span>
                                      {name} <span className="text-muted-foreground text-xs">{needs}</span>
                                  </span>
                                  <Badge variant="secondary" className={cn('px-2.5 py-1', states[state].tone)}>
                                      {states[state].label}
                                  </Badge>
                              </li>
                          ))
                        : [...appPermissions, ...appEvents].map(({ name }) => (
                              <li key={name} className="flex min-h-11 items-center px-3 py-2">
                                  <Skeleton className="h-4 w-48" />
                              </li>
                          ))}
                </ul>
            )}
            {found('pending') && (
                <p className="text-sm">
                    GitHub is waiting for the account or organization owner to accept the new permissions.{' '}
                    <GitHubLink href={data!.installationUrl}>Review them in the installation's settings</GitHubLink>
                </p>
            )}
            {found('missing') && (
                <p className="text-sm">
                    The app does not request everything it needs. Add what is missing, then accept it on the installation.{' '}
                    <GitHubLink href={data!.permissionsUrl}>Edit the app's permissions</GitHubLink>
                </p>
            )}
            {data && (
                <p className="text-sm">
                    <GitHubLink href={data.installationUrl}>Installation settings</GitHubLink>
                </p>
            )}
        </SectionCard>
    );
}
