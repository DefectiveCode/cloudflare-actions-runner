import type { Health } from './activity';

export type Onboarding = {
    githubApp: 'none' | 'registered';
    repositories: number;
    limitsConfirmed: boolean;
    firstJob: 'none' | 'queued' | 'running' | 'succeeded';
    emailOn?: boolean;
    permissionsMissing?: boolean;
};

export const setupSteps = [
    {
        id: 'github',
        title: 'Connect GitHub',
        optional: false,
        done: (state: Onboarding) => state.githubApp === 'registered' && !state.permissionsMissing,
    },
    { id: 'repositories', title: 'Choose repositories', optional: false, done: (state: Onboarding) => state.repositories > 0 },
    { id: 'limits', title: 'Runner limits', optional: false, done: (state: Onboarding) => state.limitsConfirmed },
    { id: 'test', title: 'Run a test', optional: false, done: (state: Onboarding) => state.firstJob === 'succeeded' },
    { id: 'email', title: 'Email reports', optional: true, done: (state: Onboarding) => state.emailOn === true },
] as const;

export type StepId = (typeof setupSteps)[number]['id'];

export const reachableStep = (onboarding: Onboarding) => currentStep({ ...onboarding, permissionsMissing: false });

export function currentStep(onboarding: Onboarding): number {
    const required = setupSteps.filter((step) => !step.optional);
    const unfinished = required.findIndex((step) => !step.done(onboarding));
    return unfinished === -1 ? required.length - 1 : unfinished;
}

export function onboardingHealth({ repositories, firstJob }: Onboarding): Health['status'] {
    if (repositories === 0) return 'needs_setup';
    return firstJob === 'succeeded' ? 'verified' : 'connected';
}
