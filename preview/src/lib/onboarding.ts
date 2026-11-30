import { z } from 'zod';
import type { Health } from './activity';

export const onboardingSchema = z.object({
    ownerKeySet: z.stringbool(),
    githubApp: z.enum(['none', 'registered']),
    repositories: z.coerce.number().int().min(0),
    limitsConfirmed: z.stringbool(),
    firstJob: z.enum(['none', 'queued', 'running', 'succeeded']),
});

export type Onboarding = z.infer<typeof onboardingSchema>;

export const newInstallation: Onboarding = { ownerKeySet: true, githubApp: 'none', repositories: 0, limitsConfirmed: false, firstJob: 'none' };

export const onboardingCookie = 'cloudflare-actions-runner-onboarding';

export function saveOnboarding(onboarding: Onboarding): void {
    const value = new URLSearchParams(Object.entries(onboarding).map(([name, entry]) => [name, String(entry)]));
    document.cookie = `${onboardingCookie}=${value}; path=/; max-age=2592000; samesite=lax`;
}

export const setupSteps = [
    { id: 'github', title: 'Connect GitHub', done: (state: Onboarding) => state.githubApp === 'registered' },
    { id: 'repositories', title: 'Choose repositories', done: (state: Onboarding) => state.repositories > 0 },
    { id: 'limits', title: 'Runner limits', done: (state: Onboarding) => state.limitsConfirmed },
    { id: 'test', title: 'Run a test', done: (state: Onboarding) => state.firstJob === 'succeeded' },
] as const;

export type StepId = (typeof setupSteps)[number]['id'];

export function currentStep(onboarding: Onboarding): number {
    const unfinished = setupSteps.findIndex((step) => !step.done(onboarding));
    return unfinished === -1 ? setupSteps.length - 1 : unfinished;
}

export function onboardingHealth({ repositories, firstJob }: Onboarding): Health['status'] {
    if (firstJob === 'succeeded') return 'verified';
    return repositories > 0 ? 'connected' : 'needs_setup';
}
