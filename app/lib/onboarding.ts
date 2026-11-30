import type { Health } from './activity';

export type Onboarding = {
    githubApp: 'none' | 'registered';
    repositories: number;
    limitsConfirmed: boolean;
    firstJob: 'none' | 'queued' | 'running' | 'succeeded';
};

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
    if (repositories === 0) return 'needs_setup';
    return firstJob === 'succeeded' ? 'verified' : 'connected';
}
