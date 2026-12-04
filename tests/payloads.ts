export const installationId = 1;
export const webhookSecret = 'test-webhook';

export const repository = {
    id: 17273051,
    node_id: 'R_kgDOAQeRWw',
    name: 'cloudflare-actions-runner',
    full_name: 'DefectiveCode/cloudflare-actions-runner',
    private: true,
};

const headSha = 'f83a356604ae3c5d03e1b46ef4d1ca77d64a90b0';
const api = `https://api.github.com/repos/${repository.full_name}`;
const web = `https://github.com/${repository.full_name}`;

export const workflowJob = {
    id: 24,
    run_id: 42,
    run_attempt: 1,
    workflow_name: 'Cloudflare runner proof',
    name: 'Cloudflare runner proof',
    node_id: 'CR_kwDOAQeRWw',
    head_branch: 'feat/runner-live-proof',
    head_sha: headSha,
    run_url: `${api}/actions/runs/42`,
    url: `${api}/actions/jobs/24`,
    html_url: `${web}/actions/runs/42/job/24`,
    check_run_url: `${api}/check-runs/24`,
    status: 'queued',
    conclusion: null as string | null,
    created_at: '2026-11-30T03:56:04Z',
    started_at: '2026-11-30T03:56:04Z' as string | null,
    completed_at: null as string | null,
    steps: [],
    labels: ['cloudflare=42/runner=standard-3'],
    runner_id: null as number | null,
    runner_name: null as string | null,
    runner_group_id: null as number | null,
    runner_group_name: null as string | null,
};

const branch = (ref: string, sha: string) => ({ ref, sha, repo: { id: repository.id, url: api, name: repository.name } });

export const workflowRun = {
    id: 42,
    name: 'Cloudflare runner proof',
    node_id: 'WFR_kwLOAQeRW84',
    head_branch: 'feat/runner-live-proof',
    head_sha: headSha,
    path: '.github/workflows/runner-proof.yml',
    display_title: 'Update the README with new information' as string | undefined,
    run_number: 7,
    run_attempt: 1,
    event: 'pull_request',
    status: 'requested',
    conclusion: null,
    workflow_id: 159038,
    head_repository: { id: repository.id },
    actor: { id: 21031067, login: 'octocat', type: 'User' },
    triggering_actor: { id: 21031067, login: 'octocat', type: 'User' },
    pull_requests: [
        {
            url: `${api}/pulls/2`,
            id: 279147437,
            number: 2,
            head: branch('feat/runner-live-proof', headSha),
            base: branch('main', 'f95f852bd8fca8fcc58a9a2d6c842781e32a215e'),
        },
    ],
};
