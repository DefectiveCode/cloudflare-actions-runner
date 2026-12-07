import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Onboarding } from '../app/lib/onboarding';
import type { MemberSignIn } from '../app/lib/team';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));

const { SetupWizard } = await import('../app/components/dashboard/setup-wizard');
const { Fixtures } = await import('../app/components/playground/kit');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { health, installation } = await import('../app/lib/playground/activity');
const { access, emailSettings, members, registeredApp, signIns, teamOf } = await import('../app/lib/playground/settings');
const { snapshot } = await import('../app/lib/playground/run');

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const onboardings = {
    complete: { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'succeeded' },
    first: { githubApp: 'registered', repositories: 2, limitsConfirmed: false, firstJob: 'none' },
} as const;

const render = (onboarding: Onboarding, granted: typeof access.ok | 'checking' = access.ok, signIn: MemberSignIn = signIns.viewer) => {
    const data = snapshot({ onboarding: { ...onboarding }, installation: installation(), health: health.verified });
    return renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <Fixtures
                    answers={[
                        [['app-access'], granted === 'checking' ? undefined : granted],
                        [['app-deleted', data.installation.appSlug], false],
                        [['email-settings'], emailSettings()],
                        [['team'], teamOf(signIn, members)],
                        [['registered-app'], registeredApp],
                    ]}
                >
                    <SetupWizard snapshot={data} />
                </Fixtures>
            </TooltipProvider>
        </RouterContextProvider>
    );
};

test('once setup is complete, the page is a status list with a row and one action per step, and no wizard', () => {
    const markup = render(onboardings.complete);
    expect(markup).toContain('Setup status');
    for (const title of ['GitHub connection and permissions', 'Repositories', 'Runner limits', 'Team', 'Email reports', 'Test run']) {
        expect(markup).toContain(title);
    }
    for (const href of ['/settings/limits', '/settings/team', '/settings/installation']) expect(markup).toContain(`href="${href}"`);
    expect(markup).toContain('Run the demo again');
    expect(markup).not.toContain('Step 3 of');
    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toMatch(/>(Next|Back)</);
});

test('a missing permission shows on its row with the shared fix steps', () => {
    const markup = render(onboardings.complete, access.appWithoutActionsWrite);
    expect(markup).toContain('data-state="attention"');
    expect(markup).toContain('data-permission-fix');
    expect(markup).toContain(`${access.appWithoutActionsWrite.installationUrl}/permissions/update`);
    expect(render(onboardings.complete)).not.toContain('data-permission-fix');
});

test('during first-time setup the wizard is unchanged', () => {
    const markup = render(onboardings.first);
    expect(markup).toContain('Set up your runners');
    expect(markup).toContain('role="tablist"');
    expect(markup).not.toContain('Setup status');
});

test('the Team row says whether organization members can sign in without an invite', () => {
    expect(render(onboardings.complete)).toContain('Org members can sign in as Viewer');
    expect(render(onboardings.complete, access.ok, signIns.admin)).toContain('Org members can sign in as Admin');
    expect(render(onboardings.complete, access.ok, signIns.off)).toContain('Invite only');
    expect(render(onboardings.complete, access.ok, signIns.personal)).not.toContain('Invite only');
});

test('while the permission check has not answered, setup is never reported as all granted', () => {
    const status = render(onboardings.complete, 'checking');
    expect(status).toContain('Checking the GitHub App’s permissions');
    expect(status).not.toContain('has every permission it needs');
    const wizard = render({ ...onboardings.first, limitsConfirmed: true, firstJob: 'none' }, 'checking');
    expect(wizard).not.toContain('GitHub App created');
    expect(wizard).toContain(', current');
});
