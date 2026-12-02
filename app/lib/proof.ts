import type { InstanceType } from './cloudflare';

type Step = Readonly<{
    name: string;
    status: string;
    conclusion: string | null;
    startedAt: string | null;
    completedAt: string | null;
}>;

export type Job = Readonly<{
    id: number;
    repoId: number;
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
    profile: InstanceType;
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
