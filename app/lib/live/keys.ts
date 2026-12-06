import { sessionKey } from './protocol';

export const liveKeys = {
    session: sessionKey,
    snapshot: ['snapshot'],
    search: ['search'],
    history: ['history'],
    board: ['board'],
    limits: ['limits'],
    runRecords: ['run-records'],
    runRecordsFor: (repoId: number, runId: number) => ['run-records', repoId, runId] as const,
    runGraph: ['run-graph'],
    runGraphFor: (repoId: number, runId: number) => ['run-graph', repoId, runId] as const,
    runWorkflows: ['run-workflows'],
    runSignals: ['run-signal'],
    runSignal: (repoId: number, runId: number) => ['run-signal', repoId, runId] as const,
    runnerOutput: ['runner-output'],
    emailSettings: ['email-settings'],
    emailFailures: ['email-failures'],
    systemHealth: ['system-health'],
    team: ['team'],
    registeredApp: ['registered-app'],
    appAccess: ['app-access'],
    appDeleted: ['app-deleted'],
    demoRepositories: ['demo-repositories'],
} as const;

type Entry = (typeof liveKeys)[keyof typeof liveKeys];

export type AppLiveKey = Entry extends infer Key ? (Key extends (...args: never[]) => infer Built ? Built : Key) : never;

export const publishWindows = { [liveKeys.runSignals[0]]: 1000 };
