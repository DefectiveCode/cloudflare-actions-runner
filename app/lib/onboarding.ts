import type { Health } from './activity';

export type Onboarding = {
    githubApp: 'none' | 'registered';
    repositories: number;
    limitsConfirmed: boolean;
    firstJob: 'none' | 'queued' | 'running' | 'succeeded';
    emailOn?: boolean;
    teamInvited?: boolean;
    permissions?: 'ok' | 'missing' | 'unknown';
};

export const setupSteps = [
    {
        id: 'github',
        title: 'Connect GitHub',
        optional: false,
        done: (state: Onboarding) => state.githubApp === 'registered' && (state.permissions ?? 'ok') === 'ok',
    },
    { id: 'repositories', title: 'Choose repositories', optional: false, done: (state: Onboarding) => state.repositories > 0 },
    { id: 'limits', title: 'Runner limits', optional: false, done: (state: Onboarding) => state.limitsConfirmed },
    { id: 'team', title: 'Invite your team', optional: true, done: (state: Onboarding) => state.teamInvited === true },
    { id: 'email', title: 'Email reports', optional: true, done: (state: Onboarding) => state.emailOn === true },
    { id: 'test', title: 'Run a test', optional: false, done: (state: Onboarding) => state.firstJob === 'succeeded' },
] as const;

export type StepId = (typeof setupSteps)[number]['id'];

export const nextStep = (id: StepId): StepId => setupSteps[Math.min(setupSteps.findIndex((step) => step.id === id) + 1, setupSteps.length - 1)].id;

export function currentStep(onboarding: Onboarding): number {
    const unfinished = setupSteps.findIndex((step) => !step.optional && !step.done(onboarding));
    return unfinished === -1 ? setupSteps.length - 1 : unfinished;
}

export const reachableStep = (onboarding: Onboarding) => currentStep({ ...onboarding, permissions: 'ok' });

export const isReachable = (id: StepId, onboarding: Onboarding) => {
    const index = setupSteps.findIndex((step) => step.id === id);
    return setupSteps[index].optional || index <= reachableStep(onboarding);
};

export const setupComplete = (onboarding: Onboarding) => setupSteps.every((step) => step.optional || step.done(onboarding));

export function onboardingHealth({ repositories, firstJob }: Onboarding): Health['status'] {
    if (repositories === 0) return 'needs_setup';
    return firstJob === 'succeeded' ? 'verified' : 'connected';
}
