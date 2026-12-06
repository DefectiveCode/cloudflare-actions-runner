import { expect, test } from 'bun:test';
import { currentStep, isReachable, nextStep, reachableStep, setupComplete, setupSteps, type Onboarding } from '../app/lib/onboarding';

const verified: Onboarding = { githubApp: 'registered', repositories: 1, limitsConfirmed: true, firstJob: 'succeeded' };

test('the steps run GitHub, repositories, limits, team, email, then the test, and only the test is last', () => {
    expect(setupSteps.map(({ id, optional }) => [id, optional])).toEqual([
        ['github', false],
        ['repositories', false],
        ['limits', false],
        ['team', true],
        ['email', true],
        ['test', false],
    ]);
    expect(setupSteps.map(({ id }) => nextStep(id))).toEqual(['repositories', 'limits', 'team', 'email', 'test', 'test']);
});

test('team and email are optional: skipping them never blocks reaching or finishing the test', () => {
    const untested: Onboarding = { ...verified, firstJob: 'none' };
    expect(setupSteps[currentStep(untested)].id).toBe('test');
    expect(setupSteps[reachableStep(untested)].id).toBe('test');
    expect(setupComplete(untested)).toBe(false);
    for (const emailOn of [false, true]) {
        for (const teamInvited of [false, true]) expect(setupComplete({ ...verified, emailOn, teamInvited })).toBe(true);
    }
    expect(setupSteps.find(({ id }) => id === 'team')!.done({ ...verified, teamInvited: true })).toBe(true);
    expect(setupSteps.find(({ id }) => id === 'email')!.done({ ...verified, emailOn: false })).toBe(false);
});

test('a required step still waits for the ones before it', () => {
    expect(setupSteps[currentStep({ ...verified, limitsConfirmed: false })].id).toBe('limits');
    expect(setupSteps[currentStep({ ...verified, githubApp: 'none', repositories: 0 })].id).toBe('github');
});

test('opening a step by code follows the same reachability as the tabs: the test is closed until the required steps are done', () => {
    const early: Onboarding = { githubApp: 'registered', repositories: 1, limitsConfirmed: false, firstJob: 'none' };
    expect(setupSteps.map(({ id }) => [id, isReachable(id, early)])).toEqual([
        ['github', true],
        ['repositories', true],
        ['limits', true],
        ['team', true],
        ['email', true],
        ['test', false],
    ]);
    expect(isReachable('test', { ...early, limitsConfirmed: true })).toBe(true);
    expect(isReachable('test', { ...early, limitsConfirmed: true, permissions: 'unknown' })).toBe(true);
});
