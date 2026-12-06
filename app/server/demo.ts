import type { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';
import { limitAsync } from 'es-toolkit';
import { demoWorkflowFile, demoWorkflowPath, type DemoRepository } from '../lib/demo';
import type { Repository } from './coordinator';

const checksAtOnce = 5;

const notFound = (error: unknown) => {
    if (error instanceof RequestError && error.status === 404) return false;
    throw error;
};

export async function demoRepositories(client: Octokit, installed: readonly Repository[]): Promise<DemoRepository[]> {
    const hasWorkflow = limitAsync(async (full_name: string) => {
        const [owner, repo] = full_name.split('/');
        return client.request('GET /repos/{owner}/{repo}/contents/{path}', { owner, repo, path: demoWorkflowPath }).then(() => true, notFound);
    }, checksAtOnce);
    const found = await Promise.all(
        installed.map(async ({ id, full_name }) => ((await hasWorkflow(full_name)) ? [{ repoId: id, repository: full_name }] : []))
    );
    return found.flat();
}

export async function dispatchDemo(client: Octokit, repoId: number, repository: string) {
    const [owner, repo] = repository.split('/');
    const dispatch = async () => {
        const { data } = await client.request('GET /repos/{owner}/{repo}', { owner, repo });
        return client.request('POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches', {
            owner,
            repo,
            workflow_id: demoWorkflowFile,
            ref: data.default_branch,
            return_run_details: true,
        });
    };
    return dispatch().then(
        (response) => {
            const { workflow_run_id, html_url } = response.data as unknown as { workflow_run_id: number; html_url: string };
            return { state: 'started', repoId, runId: workflow_run_id, url: html_url } as const;
        },
        async (error): Promise<{ state: 'missing' } | { state: 'forbidden' }> => {
            if (error instanceof RequestError && error.status === 404) return { state: 'missing' };
            if (error instanceof RequestError && error.status === 403 && /not accessible by integration/i.test(error.message)) {
                await client.auth({ type: 'installation', refresh: true });
                return { state: 'forbidden' };
            }
            throw error;
        }
    );
}
