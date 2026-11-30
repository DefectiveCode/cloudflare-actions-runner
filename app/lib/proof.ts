type Step = Readonly<{
    name: string;
    status: string;
    conclusion: string | null;
    startedAt: string | null;
    completedAt: string | null;
}>;

export type Job = Readonly<{
    id: number;
    runId: number;
    attempt: number;
    name: string;
    repository: string;
    branch: string;
    htmlUrl: string;
    status: 'completed' | 'in_progress' | 'queued';
    conclusion: string | null;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
    runnerName: string | null;
    runnerId: number | null;
    profile: string;
    label: string;
    headSha: string;
    workflowName: string;
    workflowPath: string;
    event: string;
    actor: string;
    displayTitle: string;
    runnerGroup: string | null;
    steps: readonly Step[];
}>;

export const snapshotAt = '2026-11-30T12:25:04.540Z';

const run = {
    headSha: '96284a4d14876a45853cfd7aab98d31201a0c932',
    workflowName: 'Cloudflare runner proof',
    workflowPath: '.github/workflows/runner-proof.yml',
    event: 'push',
    actor: 'SimplyCorey',
    displayTitle: 'Expose runner staging and container lifecycle evidence',
    label: 'cloudflare=46348961303/runner=2cpu-linux-x64',
};

export const jobs: readonly Job[] = [
    {
        id: 141617802154,
        runId: 46348961303,
        attempt: 1,
        name: 'Cloudflare runner proof',
        repository: 'DefectiveCode/cloudflare-actions-runner',
        branch: 'feat/runner-live-proof',
        htmlUrl: 'https://github.com/DefectiveCode/cloudflare-actions-runner/actions/runs/46348961303/job/141617802154',
        status: 'completed',
        conclusion: 'cancelled',
        createdAt: '2026-11-30T03:44:42Z',
        startedAt: null,
        completedAt: '2026-11-30T03:47:54Z',
        runnerName: null,
        runnerId: null,
        profile: '2cpu-linux-x64',
        ...run,
        runnerGroup: null,
        steps: [],
    },
    {
        id: 141621366092,
        runId: 46348961303,
        attempt: 2,
        name: 'Cloudflare runner proof',
        repository: 'DefectiveCode/cloudflare-actions-runner',
        branch: 'feat/runner-live-proof',
        htmlUrl: 'https://github.com/DefectiveCode/cloudflare-actions-runner/actions/runs/46348961303/job/141621366092',
        status: 'completed',
        conclusion: 'success',
        createdAt: '2026-11-30T03:56:04Z',
        startedAt: '2026-11-30T03:57:47Z',
        completedAt: '2026-11-30T03:57:53Z',
        runnerName: 'proof-46348961303-7d6b3f66',
        runnerId: 4,
        profile: '2cpu-linux-x64',
        ...run,
        runnerGroup: 'Default',
        steps: [
            {
                name: 'Set up job',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-11-30T03:57:48Z',
                completedAt: '2026-11-30T03:57:49Z',
            },
            {
                name: 'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-11-30T03:57:49Z',
                completedAt: '2026-11-30T03:57:51Z',
            },
            {
                name: 'Verify runner and checkout',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-11-30T03:57:51Z',
                completedAt: '2026-11-30T03:57:51Z',
            },
            {
                name: 'Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-11-30T03:57:51Z',
                completedAt: '2026-11-30T03:57:51Z',
            },
            {
                name: 'Complete job',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-11-30T03:57:51Z',
                completedAt: '2026-11-30T03:57:51Z',
            },
        ],
    },
];
