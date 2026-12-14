import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../app/components/ui/tooltip';
import { OrganizationStatus, type OrganizationState } from '../app/components/dashboard/organization-status';
import { appSchema, appSettingsUrl, registrationUrl } from '../app/lib/github-app';
import { lookUpOrganization } from '../app/lib/github-account';

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));

const acme = { login: 'Acme', name: 'Acme Inc', avatar_url: 'https://avatars.example/1', type: 'Organization' };

function github(answers: Record<string, number | object>) {
    const asked: string[] = [];
    const request = (async (url: string) => {
        const path = new URL(url).pathname;
        asked.push(path);
        const answer = answers[path] ?? 404;
        return typeof answer === 'number' ? new Response(null, { status: answer }) : Response.json(answer);
    }) as unknown as typeof fetch;
    return { asked, request };
}

test('an organization is confirmed with its name, login and avatar', async () => {
    const { asked, request } = github({ '/orgs/acme': acme });

    expect(await lookUpOrganization('acme', request)).toEqual({ state: 'found', login: 'Acme', name: 'Acme Inc', avatar: acme.avatar_url });
    expect(asked).toEqual(['/orgs/acme']);
});

test('a login that is not an organization is told apart as a user or as nothing', async () => {
    const { request } = github({ '/users/octocat': { ...acme, login: 'octocat', type: 'User' } });

    expect(await lookUpOrganization('octocat', request)).toEqual({ state: 'user' });
    expect(await lookUpOrganization('nobody', request)).toEqual({ state: 'missing' });
});

test('a limited or failing lookup is an error, never a missing organization', async () => {
    for (const [status, message] of [
        [403, 'limiting lookups'],
        [429, 'limiting lookups'],
        [500, 'could not be reached'],
    ] as const) {
        const { request } = github({ '/orgs/acme': status });
        expect(await lookUpOrganization('acme', request).catch((error: Error) => error.message)).toContain(message);
    }
});

test('each lookup state says what to do', () => {
    const shown = (state: Partial<OrganizationState>) =>
        renderToStaticMarkup(<OrganizationStatus login="acme" checking={false} error={null} {...state} />);

    expect(shown({ checking: true })).toContain('Looking up acme');
    expect(shown({ result: { state: 'missing' } })).toContain('Organization not found');
    expect(shown({ result: { state: 'user' } })).toContain('That&#x27;s a user account — choose Personal account');
    expect(shown({ error: new Error('GitHub could not be reached. Try again.') })).toContain('could not be reached');
    expect(shown({ login: 'two words' })).toContain('Enter the organization login');
    const found = shown({ result: { state: 'found', login: 'Acme', name: 'Acme Inc', avatar: acme.avatar_url } });
    for (const part of ['Acme Inc', '>Acme<', acme.avatar_url]) expect(found).toContain(part);
    expect(shown({ login: '' })).not.toContain('<p');
});

test('a personal app is registered and managed outside any organization', () => {
    expect(appSchema.parse({ name: 'runner' })).toEqual({ name: 'runner' });
    expect(appSchema.safeParse({ name: 'runner', organization: '' }).success).toBe(false);
    expect(registrationUrl(undefined, 'abc')).toBe('https://github.com/settings/apps/new?state=abc');
    expect(registrationUrl('Acme', 'abc')).toBe('https://github.com/organizations/Acme/settings/apps/new?state=abc');
    expect(appSettingsUrl({ owner: 'octocat', slug: 'runner', personal: true })).toBe('https://github.com/settings/apps/runner');
    expect(appSettingsUrl({ owner: 'Acme', slug: 'runner', personal: false })).toBe('https://github.com/organizations/Acme/settings/apps/runner');
});

test('every field on the create-app form explains itself', async () => {
    const { CreateAppForm } = await import('../app/components/dashboard/create-app-form');
    const markup = renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
            <TooltipProvider>
                <CreateAppForm organization="" label="Create GitHub App" />
            </TooltipProvider>
        </QueryClientProvider>
    );

    for (const field of ['who owns the app', 'GitHub organization', 'App name']) expect(markup).toContain(`aria-label="About ${field}"`);
    expect(markup).toContain('Personal account');
    const submit = markup.match(/<button[^>]* type="submit"[^>]*>/)?.[0];
    expect(submit).toContain(' disabled=""');
});
