export const repository = { id: 17273051, name: 'cloudflare-actions-runner', full_name: 'DefectiveCode/cloudflare-actions-runner', private: true };

export const workflowJob = {
    id: 24,
    run_id: 42,
    run_attempt: 1,
    name: 'Cloudflare runner proof',
    head_branch: 'feat/runner-live-proof',
    head_sha: 'f83a356604ae3c5d03e1b46ef4d1ca77d64a90b0',
    html_url: 'https://github.com/DefectiveCode/cloudflare-actions-runner/actions/runs/42/job/24',
    status: 'queued',
    conclusion: null as string | null,
    created_at: '2026-11-30T03:56:04Z',
    started_at: '2026-11-30T03:56:04Z',
    completed_at: null as string | null,
    runner_id: null as number | null,
    labels: ['cloudflare=42/runner=2cpu-linux-x64'],
};

export const workflowRun = {
    id: 42,
    run_attempt: 1,
    head_branch: 'feat/runner-live-proof',
    head_sha: 'f83a356604ae3c5d03e1b46ef4d1ca77d64a90b0',
    event: 'pull_request',
    actor: { id: 21031067, login: 'octocat' },
    display_title: 'Update the README with new information',
    path: '.github/workflows/runner-proof.yml',
    pull_requests: [{ id: 279147437, number: 2 }],
};
