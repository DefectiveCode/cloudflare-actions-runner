import type { Octokit } from '@octokit/core';
import { composePaginateRest } from '@octokit/plugin-paginate-rest';
import { RequestError } from '@octokit/request-error';
import type { Artifact } from '../lib/graph';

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

export async function listArtifacts(client: Octokit, repository: string, runId: number): Promise<Artifact[]> {
    const [owner, repo] = repository.split('/');
    const artifacts = await composePaginateRest(client, 'GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts', {
        owner,
        repo,
        run_id: runId,
        per_page: 100,
    });
    return artifacts.map(({ id, name, size_in_bytes, expired, expires_at }) => ({
        id: Number(id),
        name,
        bytes: size_in_bytes,
        expired,
        expiresAt: expires_at,
    }));
}

export async function artifactLocation(client: Octokit, repository: string, artifactId: number) {
    const [owner, repo] = repository.split('/');
    return client
        .request('GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}', {
            owner,
            repo,
            artifact_id: artifactId,
            archive_format: 'zip',
            request: { redirect: 'manual' },
        })
        .then(
            ({ headers }) => headers.location,
            (error) => {
                if (error instanceof RequestError && (error.status === 404 || error.status === 410)) return undefined;
                throw error;
            }
        );
}
