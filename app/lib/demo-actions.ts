import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { requireAdmin } from './auth';
import type { DemoRepository, DemoRun } from './demo';
import { liveKeys } from './live/keys';
import { installation } from '../server/coordinator';
import { demoRepositories, dispatchDemo } from '../server/demo';
import type { Env } from '../server/env';
import { connectGitHub } from '../server/github';

const coordinator = () => installation(env as unknown as Env);

const notInstalled = 'Install the GitHub App on a repository first.';

export const getDemoRepositories = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async (): Promise<DemoRepository[]> => {
        const credentials = await coordinator().installationCredentials();
        if (!credentials) throw new Error(notInstalled);
        const github = connectGitHub(credentials);
        return demoRepositories(await github.octokit(), await github.repositories());
    });

export const demoRepositoriesQuery = () => queryOptions({ queryKey: liveKeys.demoRepositories, queryFn: () => getDemoRepositories() });

export const runDemo = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(z.object({ repoId: z.number().int().positive() }))
    .handler(async ({ data }): Promise<DemoRun> => {
        const source = await coordinator().repositorySource(data.repoId);
        if (!source) return { state: 'missing' };
        const result = await dispatchDemo(await connectGitHub(source.credentials).octokit(), data.repoId, source.repository);
        if (result.state !== 'forbidden') return result;
        const access = (await coordinator().appAccess())!;
        const requested = access.checks.some(({ name, state }) => name === 'Actions' && state === 'missing');
        return { state: 'forbidden', url: requested ? access.permissionsUrl : access.installationUrl };
    });
