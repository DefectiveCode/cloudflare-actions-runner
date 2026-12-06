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

type ValueLinkProps = { href: string; full: string; truncate: boolean | undefined; className?: string; title?: string; children: ReactNode };

function ValueLink({ full, truncate, className, title, children, href }: ValueLinkProps): ReactNode {
    return (
        <GitHubLink
            href={href}
            title={truncate ? full : title}
            className={cn(truncate ? 'max-w-full min-w-0 whitespace-nowrap' : 'inline [&_svg]:ms-1 [&_svg]:inline', className)}
        >
            {truncate ? <span className="truncate">{children}</span> : children}
        </GitHubLink>
    );
}

export const RepositoryLink = ({ repository, truncate }: { repository: string; truncate?: boolean }) => (
    <ValueLink href={repositoryUrl(repository)} full={repository} truncate={truncate}>
        {repository}
    </ValueLink>
);

export const BranchLink = ({ repository, branch, truncate }: { repository: string; branch: string; truncate?: boolean }) => (
    <ValueLink href={branchUrl(repository, branch)} full={branch} truncate={truncate}>
        {branch}
    </ValueLink>
);

export const CommitLink = ({ repository, sha, truncate }: { repository: string; sha: string; truncate?: boolean }) => (
    <ValueLink href={commitUrl(repository, sha)} full={sha} title={sha} truncate={truncate} className="font-mono">
        {sha.slice(0, 7)}
    </ValueLink>
);

export const PullRequestLink = ({
    repository,
    number,
    title,
    truncate,
}: {
    repository: string;
    number: number;
    title?: string;
    truncate?: boolean;
}) => {
    const text = title ? `#${number} ${title}` : `#${number}`;
    return (
        <ValueLink href={pullRequestUrl(repository, number)} full={text} truncate={truncate}>
            {text}
        </ValueLink>
    );
};
