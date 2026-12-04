import type { Octokit } from '@octokit/core';
import { composePaginateRest } from '@octokit/plugin-paginate-rest';
import { RequestError } from '@octokit/request-error';
import { limitAsync } from 'es-toolkit';
import { demoWorkflowFile, demoWorkflowPath, type DemoRepository } from '../lib/demo';

const checksAtOnce = 5;

const installedRepositories = (client: Octokit) => composePaginateRest(client, 'GET /installation/repositories', { per_page: 100 });

const notFound = (error: unknown) => {
    if (error instanceof RequestError && error.status === 404) return false;
    throw error;
};

export async function demoRepositories(client: Octokit): Promise<DemoRepository[]> {
    const hasWorkflow = limitAsync(async (full_name: string) => {
        const [owner, repo] = full_name.split('/');
        return client.request('GET /repos/{owner}/{repo}/contents/{path}', { owner, repo, path: demoWorkflowPath }).then(() => true, notFound);
    }, checksAtOnce);
    const found = await Promise.all(
        (await installedRepositories(client)).map(async ({ id, full_name }) =>
            (await hasWorkflow(full_name)) ? [{ repoId: Number(id), repository: full_name }] : []
        )
    );
    return found.flat();
}

export async function dispatchDemo(client: Octokit, repoId: number) {
    const repository = (await installedRepositories(client)).find(({ id }) => Number(id) === repoId);
    if (!repository) return { state: 'missing' } as const;
    const [owner, repo] = repository.full_name.split('/');
    return client
        .request('POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches', {
            owner,
            repo,
            workflow_id: demoWorkflowFile,
            ref: repository.default_branch,
            return_run_details: true,
        })
        .then(
            (response) => {
                const { workflow_run_id, html_url } = response.data as unknown as { workflow_run_id: number; html_url: string };
                return { state: 'started', repoId, runId: workflow_run_id, url: html_url } as const;
            },
            (error) => {
                if (error instanceof RequestError && error.status === 404) return { state: 'missing' } as const;
                if (error instanceof RequestError && error.status === 403 && /not accessible by integration/i.test(error.message))
                    return { state: 'forbidden' } as const;
                throw error;
            }
        );
}
