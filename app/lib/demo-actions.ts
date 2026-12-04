import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { requireAdmin } from './auth';
import type { DemoRepository, DemoRun } from './demo';
import { installation } from '../server/coordinator';
import { demoRepositories, dispatchDemo } from '../server/demo';
import type { Env } from '../server/env';
import { connectGitHub } from '../server/github';

const coordinator = () => installation(env as unknown as Env);

async function installationClient() {
    const credentials = await coordinator().installationCredentials();
    if (!credentials) throw new Error('Install the GitHub App on a repository first.');
    return connectGitHub(credentials).octokit();
}

export const getDemoRepositories = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<DemoRepository[]> => demoRepositories(await installationClient()));

export const demoRepositoriesQuery = () => queryOptions({ queryKey: ['demo-repositories'], queryFn: () => getDemoRepositories() });

export const runDemo = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(z.object({ repoId: z.number().int().positive() }))
    .handler(async ({ data }): Promise<DemoRun> => {
        const result = await dispatchDemo(await installationClient(), data.repoId);
        if (result.state !== 'forbidden') return result;
        const access = (await coordinator().appAccess())!;
        const requested = access.checks.some(({ name, state }) => name === 'Actions' && state === 'missing');
        return { state: 'forbidden', url: requested ? access.permissionsUrl : access.installationUrl };
    });
