import type { ReactNode } from 'react';
import { Icon } from '~/components/ui/icon';
import { branchUrl, commitUrl, pullRequestUrl, repositoryUrl } from '~/lib/jobs';
import { cn } from '~/lib/utils';

type GitHubLinkProps = { href: string; className?: string; title?: string; children: ReactNode };

export function GitHubLink({ href, className, title, children }: GitHubLinkProps): ReactNode {
    return (
        <a
            href={href}
            title={title}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('inline-flex items-center gap-1 wrap-anywhere underline underline-offset-4', className)}
            onKeyDown={(event) => event.key === 'Enter' && event.stopPropagation()}
        >
            {children}
            <Icon name="arrow-up-right-from-square" size={10} />
        </a>
    );
}

export const RepositoryLink = ({ repository }: { repository: string }) => <GitHubLink href={repositoryUrl(repository)}>{repository}</GitHubLink>;

export const BranchLink = ({ repository, branch }: { repository: string; branch: string }) => (
    <GitHubLink href={branchUrl(repository, branch)}>{branch}</GitHubLink>
);

export const CommitLink = ({ repository, sha }: { repository: string; sha: string }) => (
    <GitHubLink href={commitUrl(repository, sha)} title={sha} className="font-mono">
        {sha.slice(0, 7)}
    </GitHubLink>
);

export const PullRequestLink = ({ repository, number }: { repository: string; number: number }) => (
    <GitHubLink href={pullRequestUrl(repository, number)}>#{number}</GitHubLink>
);
