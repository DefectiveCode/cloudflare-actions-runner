export const demoWorkflowFile = 'defective-runners-demo.yml';

export const demoWorkflowPath = `.github/workflows/${demoWorkflowFile}`;

import type { AppAccess } from './github-app';

export type DemoRepository = Readonly<{ repoId: number; repository: string }>;

export type DemoRun =
    | Readonly<{ state: 'started'; repoId: number; runId: number; url: string }>
    | Readonly<{ state: 'missing' }>
    | Readonly<{ state: 'forbidden'; access: AppAccess }>;
