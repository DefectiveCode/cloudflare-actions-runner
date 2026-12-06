import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SectionCard } from '~/components/app/section-card';
import { Button } from '~/components/ui/button';
import { GitHubLink } from '~/components/app/github-link';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { registeredAppQuery } from '~/lib/auth';
import { appSettingsUrl } from '~/lib/github-app';
import { appAccessQuery } from '~/lib/snapshot';

export function GitHubAppSettings(): ReactNode {
    const { data } = useQuery(registeredAppQuery());
    const { data: access } = useQuery(appAccessQuery());
    if (!data?.app) return null;
    const { slug, owner } = data.app;
    return (
        <SectionCard title="GitHub App">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Name</dt>
                <dd className="font-medium wrap-anywhere">{slug}</dd>
                <dt className="text-muted-foreground">Owner</dt>
                <dd className="font-medium wrap-anywhere">{owner}</dd>
            </dl>
            <p className="text-muted-foreground text-sm">The app’s logo and description are changed on GitHub.</p>
            <PermissionProblem />
            <div className="flex flex-wrap gap-2">
                <Button asChild className="min-h-11 no-underline">
                    <GitHubLink href={appSettingsUrl(data.app)}>Configure GitHub App</GitHubLink>
                </Button>
                {access && (
                    <>
                        <Button asChild variant="outline" className="min-h-11 no-underline">
                            <GitHubLink href={access.permissionsUrl}>Edit permissions</GitHubLink>
                        </Button>
                        <Button asChild variant="outline" className="min-h-11 no-underline">
                            <GitHubLink href={access.installationUrl}>Manage installation</GitHubLink>
                        </Button>
                    </>
                )}
            </div>
        </SectionCard>
    );
}
