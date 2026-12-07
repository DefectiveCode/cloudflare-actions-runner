import { generateKeyPairSync } from 'node:crypto';
import { repository, workflowJob } from './payloads';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;

export const privateKey = (type: 'pkcs1' | 'pkcs8') => keys.export({ type, format: 'pem' }) as string;

export const storedSecret = 'stored-webhook-secret';
export const replacementSecret = 'replacement-webhook-secret';

const conversions: Record<string, { id: number; slug: string; webhook_secret: string; owner?: object }> = {
    'personal-code': { id: 9, slug: 'runner-personal', webhook_secret: storedSecret, owner: { login: 'octocat', type: 'User' } },
    'good-code': { id: 7, slug: 'runner-test', webhook_secret: storedSecret },
    'second-code': { id: 8, slug: 'runner-second', webhook_secret: replacementSecret },
};

export const githubUsers: Record<string, { id: number; login: string }> = {
    owner: { id: 1000001, login: 'owner' },
    octocat: { id: 21031067, login: 'octocat' },
    hubot: { id: 480938, login: 'hubot' },
};

const profile = ({ id, login }: { id: number; login: string }) => ({
    id,
    login,
    type: 'User',
    name: `${login} name`,
    email: `public-${login}@example.com`,
    avatar_url: `https://avatars.example/${id}`,
});

const runs: Record<string, number> = { queued: 5, in_progress: 6 };

export function fakeGitHub() {
    const calls: { call: string; body?: unknown }[] = [];
    const installed = [{ id: repository.id, full_name: repository.full_name }];

    const state: {
        deleted: boolean;
        checks?: number;
        checkRejects?: 'status' | 'everything';
        requested?: object;
        granted?: object;
        uninstalled?: boolean;
        demoMissing?: boolean;
        organizationMembers?: string[];
        beforeMembership?: () => Promise<unknown>;
        membersDenied?: boolean;
        dispatch?: number;
        failing?: string;
        beforeRepositories?: () => Promise<unknown>;
        beforeUser?: () => Promise<unknown>;
        beforeProfile?: () => Promise<unknown>;
        beforeConversion?: () => Promise<unknown>;
        publicEmail?: string | null;
        userAuthorization?: string | null;
        releases?: object[];
        deliveryPages?: number;
    } = { deleted: false };

    async function handle(request: Request) {
        const { hostname, pathname, search, searchParams } = new URL(request.url);
        const text = await request.text();
        const call = `${request.method} ${pathname}${search}`;
        calls.push(text ? { call, body: text.startsWith('{') ? JSON.parse(text) : text } : { call });

        if (hostname === 'github.com' && pathname === '/login/oauth/access_token') {
            const code = new URLSearchParams(text).get('code');
            return Response.json({ access_token: `user-token-${code}`, token_type: 'bearer' });
        }
        if (pathname === '/user') {
            await state.beforeProfile?.();
            const login = request.headers.get('Authorization')!.split('user-token-')[1];
            const found = profile(githubUsers[login]);
            return Response.json(state.publicEmail === undefined ? found : { ...found, email: state.publicEmail });
        }
        if (pathname === '/repos/actions/runner/releases') return Response.json(state.releases ?? []);
        const username = pathname.match(/^\/users\/(.+)$/)?.[1]?.toLowerCase();
        if (username) {
            state.userAuthorization = request.headers.get('Authorization');
            await state.beforeUser?.();
            return githubUsers[username] ? Response.json(profile(githubUsers[username])) : Response.json({ message: 'Not Found' }, { status: 404 });
        }

        const conversion = conversions[pathname.match(/^\/app-manifests\/(.+)\/conversions$/)?.[1] ?? ''];
        if (conversion) {
            await state.beforeConversion?.();
            return Response.json(
                {
                    owner: { login: 'DefectiveCode', type: 'Organization' },
                    ...conversion,
                    client_id: 'client',
                    client_secret: 'oauth-client-secret',
                    pem: privateKey('pkcs1'),
                },
                { status: 201 }
            );
        }
        if (pathname === '/app/installations/99/access_tokens') {
            return Response.json({ token: 'installation-token', expires_at: new Date(Date.now() + 3_600_000).toISOString() }, { status: 201 });
        }
        if (pathname.includes('/check-runs')) {
            if (state.checks === 403) return Response.json({ message: 'Resource not accessible by integration' }, { status: 403 });
            if (state.checks) return Response.json({ message: 'You have exceeded a secondary rate limit' }, { status: state.checks });
            if (state.checkRejects === 'everything' || (state.checkRejects === 'status' && JSON.parse(text).status === 'in_progress')) {
                return Response.json({ message: 'Validation Failed' }, { status: 422 });
            }
            return Response.json({ id: 88 }, { status: request.method === 'POST' ? 201 : 200 });
        }
        if (request.method === 'DELETE' && pathname === '/app/installations/99') {
            if (!request.headers.get('Authorization')?.startsWith('bearer ey')) return Response.json({ message: 'jwt required' }, { status: 401 });
            if (state.uninstalled) return Response.json({ message: 'Not Found' }, { status: 404 });
            state.uninstalled = true;
            return new Response(null, { status: 204 });
        }
        if (pathname.startsWith('/app/hook/deliveries')) {
            if (!request.headers.get('Authorization')?.startsWith('bearer ey')) return Response.json({ message: 'jwt required' }, { status: 401 });
            if (request.method === 'POST') return Response.json({}, { status: 202 });
            const page = Number(searchParams.get('cursor') ?? 0);
            const next = `<https://api.github.com/app/hook/deliveries?per_page=100&cursor=${page + 1}>; rel="next"`;
            return Response.json(
                [{ id: 30 - page, delivered_at: `2026-12-0${3 - page}T00:00:00Z` }],
                page < (state.deliveryPages ?? 3) - 1 ? { headers: { link: next } } : {}
            );
        }
        const account = pathname.match(/^\/user\/(\d+)$/);
        if (account) {
            const found = Object.values(githubUsers).find(({ id }) => id === Number(account[1]));
            return found ? Response.json(profile(found)) : Response.json({ message: 'Not Found' }, { status: 404 });
        }
        const membership = pathname.match(/^\/orgs\/[^/]+\/members\/(.+)$/);
        if (membership) {
            await state.beforeMembership?.();
            if (state.membersDenied) {
                return new Response(null, {
                    status: 302,
                    headers: { location: `https://api.github.com/orgs/DefectiveCode/public_members/${membership[1]}` },
                });
            }
            return state.organizationMembers?.includes(membership[1])
                ? new Response(null, { status: 204 })
                : Response.json({ message: 'Not Found' }, { status: 404 });
        }
        if (pathname === '/app') return Response.json({ message: 'app', ...state.requested }, { status: state.deleted ? 404 : 200 });
        if (request.method === 'GET' && pathname === '/app/installations/99') {
            if (!request.headers.get('Authorization')?.startsWith('bearer ey')) return Response.json({ message: 'jwt required' }, { status: 401 });
            return Response.json({ id: 99, html_url: 'https://github.com/organizations/DefectiveCode/settings/installations/99', ...state.granted });
        }
        if (state.failing && pathname.startsWith(`/repos/${state.failing}/`)) return Response.json({ message: 'broken' }, { status: 500 });
        if (pathname === '/installation/repositories') await state.beforeRepositories?.();
        if (pathname === '/installation/repositories') return Response.json({ total_count: installed.length, repositories: installed });
        if (request.method === 'GET' && pathname === `/repos/${repository.full_name}`)
            return Response.json({ ...repository, default_branch: 'main' });
        if (pathname.endsWith('/contents/.github%2Fworkflows%2Fdefective-runners-demo.yml')) {
            return state.demoMissing ? Response.json({ message: 'Not Found' }, { status: 404 }) : Response.json({ type: 'file' });
        }
        if (pathname.endsWith('/actions/workflows/defective-runners-demo.yml/dispatches')) {
            if (state.dispatch === 403) return Response.json({ message: 'Resource not accessible by integration' }, { status: 403 });
            if (state.dispatch) return Response.json({ message: 'Not Found' }, { status: state.dispatch });
            return Response.json({ workflow_run_id: 4242, html_url: `https://github.com/${repository.full_name}/actions/runs/4242` });
        }
        if (pathname.endsWith('/actions/runners/generate-jitconfig')) {
            return Response.json({ runner: { id: 31 }, encoded_jit_config: 'encoded-jit' }, { status: 201 });
        }
        if (pathname.endsWith('/actions/runs')) {
            const found = { id: runs[searchParams.get('status')!], run_attempt: 1, head_repository: { id: repository.id }, pull_requests: null };
            return Response.json({ total_count: 1, workflow_runs: [found] });
        }
        const actions = `/repos/${repository.full_name}/actions`;
        const signed = (location: string) => new Response(null, { status: 302, headers: { location } });
        if (hostname === 'logs.example') return new Response('2026-12-02T20:46:13.0000000Z hello from the log');
        if (pathname === `${actions}/jobs/11/logs`) return signed('https://logs.example/signed');
        if (pathname === `${actions}/artifacts/11/zip`) return signed('https://artifacts.example/signed');
        if (pathname === `${actions}/artifacts/12/zip`) return Response.json({ message: 'Artifact has expired' }, { status: 410 });
        if (pathname === `${actions}/runs/7/artifacts`) {
            const artifact = { id: 11, name: 'build-output', size_in_bytes: 1500, expired: false, expires_at: '2027-03-02T00:00:00Z' };
            return Response.json({ total_count: 1, artifacts: [artifact] });
        }
        const run = Number(pathname.match(/\/runs\/(\d+)\/jobs$/)?.[1]);
        if (run) {
            const job = { ...workflowJob, run_id: run };
            return Response.json({
                total_count: 2,
                jobs: [
                    { ...job, id: run * 100 + 1 },
                    { ...job, id: run * 100 + 2, status: 'in_progress' },
                ],
            });
        }
        const runner = Number(pathname.match(/\/actions\/runners\/(\d+)$/)?.[1]);
        if (runner === 404 || runner === 422) return Response.json({ message: 'refused' }, { status: runner });
        if (runner) return new Response(null, { status: 204 });
        return Response.json({ message: 'Not Found' }, { status: 404 });
    }

    return { calls, installed, handle, state };
}
