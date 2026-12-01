import { afterAll, beforeAll, expect, test } from 'bun:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Miniflare } from 'miniflare';
import type { TestCoordinator } from './fixture';
import { installationId, repository, workflowJob } from './payloads';
import { bundle, coordinator, deliver, start } from './runtime';

const teamDomain = 'https://runner-test.cloudflareaccess.com';
const audience = 'runner-audience';

let open: Miniflare;
let guarded: Miniflare;
let audienceOnly: Miniflare;
let teamOnly: Miniflare;
let sign: (claims?: { aud?: string; iss?: string; expires?: string | null }) => Promise<string>;

beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const keys = { keys: [{ ...(await exportJWK(publicKey)), kid: 'current', alg: 'RS256' }] };
    sign = ({ aud = audience, iss = teamDomain, expires = '5m' } = {}) => {
        const token = new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'current' }).setAudience(aud).setIssuer(iss);
        return (expires === null ? token : token.setExpirationTime(expires)).sign(privateKey);
    };
    const script = await bundle('tests/fixture.ts');
    const boot = (bindings: Record<string, string>) =>
        start(script, {
            bindings,
            durableObjects: { COORDINATOR: { className: 'TestCoordinator', useSQLite: true } },
            outboundService: (request: { url: string }) =>
                request.url === `${teamDomain}/cdn-cgi/access/certs` ? Response.json(keys) : new Response(null, { status: 404 }),
        });
    open = boot({});
    guarded = boot({ ACCESS_AUD: audience, ACCESS_TEAM_DOMAIN: teamDomain });
    audienceOnly = boot({ ACCESS_AUD: audience });
    teamOnly = boot({ ACCESS_TEAM_DOMAIN: teamDomain });
});
afterAll(() => Promise.all([open, guarded, audienceOnly, teamOnly].map((runtime) => runtime.dispose())));

const status = async (runtime: Miniflare, path: string, token?: string, init: RequestInit = {}) =>
    (await fetch(new URL(path, await runtime.ready), { ...init, headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} })).status;

test('without either Access value requests are served as before', async () => {
    expect(await status(open, '/')).toBe(404);
});

test('with both values only a valid Access token for this application gets through', async () => {
    for (const path of ['/', '/sign-in', '/github/created', '/github/webhook', '/_serverFn/anything']) {
        expect(await status(guarded, path)).toBe(403);
    }
    expect(await status(guarded, '/', undefined, { method: 'POST' })).toBe(403);
    expect(await status(guarded, '/', await sign())).toBe(404);
    expect(await status(guarded, '/', await sign({ aud: 'another-application' }))).toBe(403);
    expect(await status(guarded, '/', await sign({ iss: 'https://another-team.cloudflareaccess.com' }))).toBe(403);
    expect(await status(guarded, '/', await sign({ expires: '-5m' }))).toBe(403);
    expect(await status(guarded, '/', await sign({ expires: null }))).toBe(403);
});

test('exactly one Access value set refuses every request and says so', async () => {
    for (const runtime of [audienceOnly, teamOnly]) {
        const response = await fetch(new URL('/', await runtime.ready), { headers: { 'Cf-Access-Jwt-Assertion': await sign() } });
        expect([response.status, await response.text()]).toEqual([403, 'Set both ACCESS_AUD and ACCESS_TEAM_DOMAIN, or neither.']);
    }
});

test('the signed GitHub webhook needs no Access token', async () => {
    const stub = (await coordinator(guarded)) as unknown as TestCoordinator;
    await stub.install([repository.full_name]);
    const response = await deliver(await guarded.ready, 'workflow_job', 'delivery', {
        action: 'queued',
        repository,
        installation: { id: installationId },
        workflow_job: workflowJob,
    });
    expect(response.status).toBe(204);
});
