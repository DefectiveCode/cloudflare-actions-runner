import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SectionCard } from '~/components/app/section-card';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { getRegisteredApp } from '~/lib/auth';
import { appSettingsUrl } from '~/lib/github-app';
import { appAccessQuery } from '~/lib/snapshot';

function ExternalButton({ href, variant, children }: { href: string; variant: 'default' | 'outline'; children: ReactNode }): ReactNode {
    return (
        <Button asChild variant={variant} className="min-h-11">
            <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
                <Icon name="arrow-up-right-from-square" size={12} />
            </a>
        </Button>
    );
}

export function GitHubAppSettings(): ReactNode {
    const { data } = useQuery({ queryKey: ['registered-app'], queryFn: () => getRegisteredApp() });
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
            <p className="text-muted-foreground text-sm">The app’s logo, description and permissions are changed on GitHub.</p>
            <div className="flex flex-wrap gap-2">
                <ExternalButton variant="default" href={appSettingsUrl(data.app)}>
                    Configure GitHub App
                </ExternalButton>
                {access && (
                    <ExternalButton variant="outline" href={access.installationUrl}>
                        Manage installation
                    </ExternalButton>
                )}
            </div>
        </SectionCard>
    );
}
