import type { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';

const downloadTimeoutMs = 30 * 1000;

const missing = 'GitHub has no log for this job.';

export async function readJobLog(client: Octokit, repository: string, jobId: number) {
    const [owner, repo] = repository.split('/');
    const { headers } = await client
        .request('GET /repos/{owner}/{repo}/actions/jobs/{job_id}/logs', { owner, repo, job_id: jobId, request: { redirect: 'manual' } })
        .catch((error) => {
            throw error instanceof RequestError && (error.status === 404 || error.status === 410) ? new Error(missing) : error;
        });
    const response = await fetch(headers.location!, { signal: AbortSignal.timeout(downloadTimeoutMs) });
    if (!response.ok) throw new Error(missing);
    return response.text();
}
