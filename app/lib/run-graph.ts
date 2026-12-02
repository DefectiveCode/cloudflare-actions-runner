import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { requireOwner } from './auth';
import type { RunGraph } from './graph';
import { fallbackRefetchMs } from './session';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';
import { readJobLog } from '../server/actions';
import { connectGitHub } from '../server/github';
import { readRunGraph } from '../server/run-graph';

const id = z.number().int().positive();

export const runSchema = z.object({ repoId: id, runId: id });

const graphSchema = runSchema.extend({ since: z.number().int().nonnegative() });

export const getRunGraph = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(graphSchema)
    .handler(async ({ data }): Promise<RunGraph> => {
        const source = await installation(env as unknown as Env).runSource(data.repoId, data.runId);
        if (!source) throw new Error('This run’s repository is not connected to the GitHub App.');
        const { credentials, ...run } = source;
        return readRunGraph(await connectGitHub(credentials).octokit(), { ...run, runId: data.runId, since: data.since });
    });

const logSchema = z.object({ repoId: id, jobId: id });

export const getJobLog = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .validator(logSchema)
    .handler(async ({ data }): Promise<string> => {
        const source = await installation(env as unknown as Env).repositorySource(data.repoId);
        if (!source) throw new Error('This job’s repository is not connected to the GitHub App.');
        return readJobLog(await connectGitHub(source.credentials).octokit(), source.repository, data.jobId);
    });

export const jobLogQuery = (repoId: number, jobId: number) =>
    queryOptions({
        queryKey: ['job-log', repoId, jobId],
        queryFn: () => getJobLog({ data: { repoId, jobId } }),
        staleTime: Number.POSITIVE_INFINITY,
        retry: 3,
        retryDelay: 2_000,
    });

export const runGraphKey = ['run-graph'];
export const runSignalKey = (repoId: number, runId: number) => ['run-signal', repoId, runId];

export const runGraphQuery = (repoId: number, runId: number) =>
    queryOptions({
        queryKey: [...runGraphKey, repoId, runId],
        queryFn: ({ client }) => getRunGraph({ data: { repoId, runId, since: client.getQueryData<number>(runSignalKey(repoId, runId)) ?? 0 } }),
        refetchOnMount: 'always',
        refetchInterval: ({ state }) => (state.data && state.data.run.status !== 'completed' ? fallbackRefetchMs : false),
    });
