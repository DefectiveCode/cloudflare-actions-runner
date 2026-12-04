export const sessionCookie = '__Host-runner_session';
export const claimCookie = '__Host-runner_claim';
export const stateCookie = '__Host-runner_oauth_state';
export const livePath = '/live';
export const authPath = '/api/auth';
export const signInPath = '/sign-in';

const self = 'https://self.invalid';

export function returnPath(requested: string) {
    if (!requested.startsWith('/') || !URL.canParse(requested, self)) return;
    const { origin, pathname, search } = new URL(requested, self);
    if (origin === self && !pathname.startsWith('//')) return `${pathname}${search}`;
}
export const sessionEnded = 1008;
export const changedMessage = 'changed';
export const signedOutMessage = 'signed-out';
export const profileMessage = 'profile';
export type RunSignal = Readonly<{ repoId: number; runId: number; at: number }>;
export const fallbackRefetchMs = 60_000;
