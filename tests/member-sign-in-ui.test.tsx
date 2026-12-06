import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));

const { MemberSignIn } = await import('../app/components/dashboard/member-sign-in');
const { Fixtures } = await import('../app/components/playground/kit');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { access, signIns } = await import('../app/lib/playground/settings');

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = (signIn: (typeof signIns)[keyof typeof signIns], granted = access.ok) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <Fixtures answers={[[['app-access'], granted]]}>
                    <MemberSignIn signIn={signIn} />
                </Fixtures>
            </TooltipProvider>
        </RouterContextProvider>
    );

test('the setting offers a toggle and a role, warns about Admin, and shows its current state', () => {
    const off = render(signIns.off);
    expect(off).toContain('Let members of acme sign in without an invite');
    expect(off).not.toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(off).toContain('Admin lets every member of the organization');
    expect(render(signIns.viewer)).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(render(signIns.admin)).toMatch(/aria-checked="true"[^>]*value="admin"/);
});

test('without the Members permission the toggle is replaced by the shared fix steps', () => {
    const markup = render(signIns.off, access.appWithoutMembers);
    expect(markup).not.toContain('type="checkbox"');
    expect(markup).toContain('data-permission-fix');
    expect(markup).toContain('Under <strong>Organization permissions</strong>, set <strong>Members</strong> to <strong>Read-only</strong>');
    expect(markup).toContain(`${access.appWithoutMembers.installationUrl}/permissions/update`);
});

test('a personal account has no organization to check, so nothing is offered', () => {
    expect(render(signIns.personal)).toBe('');
});
