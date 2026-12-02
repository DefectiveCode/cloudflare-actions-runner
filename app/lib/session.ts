export const sessionCookie = '__Host-runner_session';
export const livePath = '/live';
export const sessionEnded = 1008;
export const changedMessage = 'changed';
export const signedOutMessage = 'signed-out';
export type RunSignal = Readonly<{ repoId: number; runId: number; at: number }>;
export const fallbackRefetchMs = 60_000;
