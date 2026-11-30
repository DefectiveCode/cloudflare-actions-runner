import { generateKeyPairSync } from 'node:crypto';
import { repository, workflowJob } from './payloads';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;

export const privateKey = (type: 'pkcs1' | 'pkcs8') => keys.export({ type, format: 'pem' }) as string;

export const storedSecret = 'stored-webhook-secret';

const runs: Record<string, number> = { queued: 5, in_progress: 6 };

export function fakeGitHub() {
    const calls: { call: string; body?: unknown }[] = [];
    const installed = [{ id: repository.id, full_name: repository.full_name }];

    async function handle(request: Request) {
        const { pathname, search, searchParams } = new URL(request.url);
        const text = await request.text();
        const call = `${request.method} ${pathname}${search}`;
        calls.push(text ? { call, body: JSON.parse(text) } : { call });

        if (pathname === '/app-manifests/good-code/conversions') {
            return Response.json(
                {
                    id: 7,
                    slug: 'runner-test',
                    client_id: 'client',
                    client_secret: 'never-stored',
                    owner: { login: 'DefectiveCode' },
                    pem: privateKey('pkcs1'),
                    webhook_secret: storedSecret,
                },
                { status: 201 }
            );
        }
        if (pathname === '/app/installations/99/access_tokens') {
            return Response.json({ token: 'installation-token', expires_at: new Date(Date.now() + 3_600_000).toISOString() }, { status: 201 });
        }
        if (pathname === '/installation/repositories') return Response.json({ total_count: installed.length, repositories: installed });
        if (pathname.endsWith('/actions/runners/generate-jitconfig')) {
            return Response.json({ runner: { id: 31 }, encoded_jit_config: 'encoded-jit' }, { status: 201 });
        }
        if (pathname.endsWith('/actions/runs')) {
            return Response.json({ total_count: 1, workflow_runs: [{ id: runs[searchParams.get('status')!] }] });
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

    return { calls, installed, handle };
}
