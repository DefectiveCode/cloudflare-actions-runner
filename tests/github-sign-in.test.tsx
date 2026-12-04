import { afterAll, expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const actual = { ...(await import('../app/lib/auth-client')) };
const signInWithGitHub = mock(async (_callbackURL?: string) => {});
mock.module('~/lib/auth-client', () => ({ ...actual, signInWithGitHub }));
afterAll(() => {
    mock.module('~/lib/auth-client', () => actual);
});

const { GitHubSignIn } = await import('../app/components/app/github-sign-in');

test('the rendered sign-in button forwards its callbackURL to GitHub sign-in', async () => {
    let button: ReactElement<{ onClick?: () => void }> | undefined;
    function Probe(): ReactNode {
        const tree = GitHubSignIn({ callbackURL: '/runs/1/2?job=3' }) as ReactElement<{ children: ReactNode }>;
        button = Children.toArray(tree.props.children)
            .filter(isValidElement<{ onClick?: () => void }>)
            .find((child) => child.props.onClick);
        return tree;
    }
    const markup = renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
            <Probe />
        </QueryClientProvider>
    );
    expect(markup).toContain('Sign in with GitHub');
    button!.props.onClick!();
    await Bun.sleep(0);
    expect(signInWithGitHub.mock.calls).toEqual([['/runs/1/2?job=3']]);
});
