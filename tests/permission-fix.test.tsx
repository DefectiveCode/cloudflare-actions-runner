import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { currentStep, reachableStep, setupSteps, type Onboarding } from '../app/lib/onboarding';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));

const { AppPermissions } = await import('../app/components/dashboard/app-permissions');
const { PermissionFix } = await import('../app/components/dashboard/permission-fix');
const { GitHubStep } = await import('../app/components/dashboard/setup-steps');
const { Fixtures } = await import('../app/components/playground/kit');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { access } = await import('../app/lib/playground/settings');

const wrap = (granted: typeof access.ok, content: React.ReactNode) =>
    renderToStaticMarkup(
        <TooltipProvider>
            <Fixtures answers={[[['app-access'], granted]]}>{content}</Fixtures>
        </TooltipProvider>
    );

const checked = (markup: string) => markup.slice(markup.indexOf('<ul aria-label="Permissions and events"'), markup.indexOf('Installation settings'));

test('Health and the Connect GitHub step render one permission check from the same data', () => {
    for (const granted of [access.appWithoutActionsWrite, access.pending, access.missing]) {
        const health = wrap(granted, <AppPermissions />);
        const setup = wrap(granted, <GitHubStep organization="acme" registered done={false} deleted={false} onContinue={() => {}} />);
        expect(checked(health)).toContain('data-permission-fix');
        expect(checked(setup)).toBe(checked(health));
    }
});

test('a missing permission says what is held and needed, and each step links to the page where it happens', () => {
    const markup = wrap(access.appWithoutActionsWrite, <PermissionFix access={access.appWithoutActionsWrite} />);
    expect(markup).toContain(
        'Actions</strong>: not requested by the app. It has <strong>Read-only</strong> and needs <strong>Read and write</strong>'
    );
    expect(markup).toContain('Under <strong>Repository permissions</strong>, set <strong>Actions</strong> to <strong>Read and write</strong>');
    expect(markup.indexOf(access.appWithoutActionsWrite.permissionsUrl)).toBeLessThan(markup.indexOf('Save changes'));
    expect(markup.indexOf('Save changes')).toBeLessThan(markup.indexOf(`${access.ok.installationUrl}/permissions/update`));
});

test('a permission the app already requests only needs accepting on the installation', () => {
    const markup = wrap(access.pending, <PermissionFix access={access.pending} only={['actions']} />);
    expect(markup).toContain('waiting for you to accept');
    expect(markup).not.toContain(access.pending.permissionsUrl);
    expect(markup).toContain(`${access.pending.installationUrl}/permissions/update`);
    expect(wrap(access.ok, <PermissionFix access={access.ok} />)).toBe('');
});

test('the Connect GitHub step is not done while a permission is missing, yet later steps stay reachable', () => {
    const connected: Onboarding = { githubApp: 'registered', repositories: 2, limitsConfirmed: true, firstJob: 'none' };
    const flagged = { ...connected, permissions: 'missing' as const };
    expect(setupSteps[0].done(connected)).toBe(true);
    expect(setupSteps[0].done(flagged)).toBe(false);
    expect(setupSteps[currentStep(flagged)].id).toBe('github');
    expect(setupSteps[reachableStep(flagged)].id).toBe('test');
    expect(setupSteps[0].done({ ...connected, permissions: 'unknown' })).toBe(false);
});
