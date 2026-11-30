import type { QueuedJobs, WorkflowJob } from './coordinator';

export type RepositoryName = { owner: string; repo: string };

export type JitRequest = RepositoryName & { name: string; labels: string[] };

export type Deletion = 'deleted' | 'absent';

export interface GitHubClient {
    readonly connected: boolean;
    jitConfig(request: JitRequest): Promise<{ runnerId: number; encodedJitConfig: string }>;
    deleteRunner(request: RepositoryName & { runnerId: number }): Promise<Deletion>;
    job(request: RepositoryName & { jobId: number }): Promise<WorkflowJob>;
    queuedJobs(): Promise<QueuedJobs[]>;
}

const refuse = async (): Promise<never> => {
    throw new Error('GitHub App not connected');
};

export const disconnected: GitHubClient = { connected: false, jitConfig: refuse, deleteRunner: refuse, job: refuse, queuedJobs: refuse };
