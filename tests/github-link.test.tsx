import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { BranchLink, CommitLink, PullRequestLink, RepositoryLink } from '../app/components/app/github-link';

test('a truncated link keeps its text clickable and carries the full value', () => {
    const cases = [
        [<RepositoryLink repository="owner/repository" truncate />, 'owner/repository', 'owner/repository'],
        [<BranchLink repository="owner/repository" branch="feat/long" truncate />, 'feat/long', 'feat/long'],
        [<CommitLink repository="owner/repository" sha="abcdef0123" truncate />, 'abcdef0123', 'abcdef0'],
        [<PullRequestLink repository="owner/repository" number={7} title="Add it" truncate />, '#7 Add it', '#7 Add it'],
    ] as const;
    for (const [link, full, shown] of cases) {
        const markup = renderToStaticMarkup(link);
        expect(markup).toStartWith('<a href="https://github.com/owner/repository');
        expect(markup).toContain(`title="${full}"`);
        expect(markup).toContain(`<span class="truncate">${shown}</span>`);
    }
    expect(renderToStaticMarkup(<BranchLink repository="owner/repository" branch="feat/long" />)).not.toContain('truncate');
});
