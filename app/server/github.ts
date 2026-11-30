export type JitRequest = { owner: string; repo: string; name: string; labels: string[] };

export interface GitHubClient {
    jitConfig(request: JitRequest): Promise<{ runnerId: number; encodedJitConfig: string }>;
}

export const disconnected: GitHubClient = {
    jitConfig: async () => {
        throw new Error('GitHub App not connected');
    },
};
