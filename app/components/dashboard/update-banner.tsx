import type { ReactNode } from 'react';
import { GitHubLink } from '~/components/app/github-link';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { repositoryUrl } from '~/lib/jobs';
import type { ProductUpdate } from '~/lib/product';

export function UpdateBanner({ current, latest, url, repository }: ProductUpdate): ReactNode {
    return (
        <Card role="region" aria-label="Update available" className="flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5">
            <Icon name="circle-info" size={14} className="shrink-0" />
            <div className="min-w-0 space-y-1">
                <p className="font-semibold">
                    Update available: v{current} → v{latest}
                </p>
                <p className="text-muted-foreground">
                    If your copy of the repository is a fork, open it on GitHub and choose <strong>Sync fork</strong>. If the Deploy button made your
                    copy, pull the release into it and push. Workers Builds then redeploys.
                </p>
                <p className="flex flex-wrap gap-x-4 gap-y-1">
                    <GitHubLink href={url}>Release notes</GitHubLink>
                    {repository && <GitHubLink href={repositoryUrl(repository)}>Open your repository</GitHubLink>}
                </p>
            </div>
        </Card>
    );
}
