import { expect, test } from 'bun:test';
import { currentStep, setupSteps, type Onboarding } from '../app/lib/onboarding';

test('email reports are an optional last step that setup never waits for', () => {
    const verified: Onboarding = { githubApp: 'registered', repositories: 1, limitsConfirmed: true, firstJob: 'succeeded' };

    expect(setupSteps.map(({ id, optional }) => [id, optional])).toEqual([
        ['github', false],
        ['repositories', false],
        ['limits', false],
        ['test', false],
        ['email', true],
    ]);
    for (const emailOn of [false, true]) expect(setupSteps[currentStep({ ...verified, emailOn })].id).toBe('test');
    expect(setupSteps[currentStep({ ...verified, firstJob: 'none' })].id).toBe('test');
    expect(setupSteps.at(-1)!.done({ ...verified, emailOn: false })).toBe(false);
    expect(setupSteps.at(-1)!.done({ ...verified, emailOn: true })).toBe(true);
});
