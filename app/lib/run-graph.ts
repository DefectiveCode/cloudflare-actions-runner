import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { requireOwner } from './auth';
import type { RunGraph } from './graph';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';
import { connectGitHub } from '../server/github';
import { readRunGraph } from '../server/run-graph';

const id = z.number().int().positive();

export const runSchema = z.object({ repoId: id, runId: id });

export const getRunGraph = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(runSchema)
    .handler(async ({ data }): Promise<RunGraph> => {
        const source = await installation(env as unknown as Env).runSource(data.repoId, data.runId);
        if (!source) throw new Error('This run’s repository is not connected to the GitHub App.');
        const { credentials, ...run } = source;
        return readRunGraph(await connectGitHub(credentials).octokit(), { ...run, runId: data.runId });
    });

export const runGraphKey = ['run-graph'];

const staleMs = 5_000;
const pollMs = 10_000;

export const runGraphQuery = (repoId: number, runId: number) =>
    queryOptions({
        queryKey: [...runGraphKey, repoId, runId],
        queryFn: () => getRunGraph({ data: { repoId, runId } }),
        staleTime: staleMs,
        refetchOnMount: 'always',
        refetchInterval: ({ state }) => (state.data && state.data.run.status !== 'completed' ? pollMs : false),
    });
