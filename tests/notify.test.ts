import { afterEach, expect, spyOn, test } from 'bun:test';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { notifyingOptions } from '../app/lib/notify';

const success = spyOn(toast, 'success').mockImplementation((() => 1) as never);
const failure = spyOn(toast, 'error').mockImplementation((() => 1) as never);

afterEach(() => {
    success.mockClear();
    failure.mockClear();
});

const run = (options: Parameters<typeof notifyingOptions<string, string>>[0], variables = 'x') =>
    new MutationObserver(new QueryClient(), notifyingOptions(options)).mutate(variables);

test('a successful mutation shows its success message as a toast, built from the result when given a function', async () => {
    await run({ mutationFn: async () => 'ok', success: 'Saved.' });
    expect(success).toHaveBeenCalledWith('Saved.');
    await run({ mutationFn: async (name) => `${name}!`, success: (data, variables) => `Saved ${data} for ${variables}.` });
    expect(success).toHaveBeenLastCalledWith('Saved x! for x.');
    expect(failure).not.toHaveBeenCalled();
});

test('a mutation without a success message, such as one that navigates away, shows no success toast', async () => {
    await run({ mutationFn: async () => 'ok' });
    await run({ mutationFn: async () => 'ok', success: () => undefined });
    expect(success).not.toHaveBeenCalled();
});

test('a failed mutation shows its reason as an error toast and still runs the caller’s own handlers', async () => {
    const seen: string[] = [];
    await expect(
        run({
            mutationFn: async () => {
                throw new Error('GitHub refused.');
            },
            success: 'Saved.',
            onError: (error) => void seen.push(error.message),
        })
    ).rejects.toThrow('GitHub refused.');
    expect(failure).toHaveBeenCalledWith('GitHub refused.');
    expect(success).not.toHaveBeenCalled();
    expect(seen).toEqual(['GitHub refused.']);
});

test('a result that is a refusal rather than an exception goes through the same error toast, and not the success toast', async () => {
    await run({ mutationFn: async () => 'forbidden', success: 'Done.', rejected: (data) => (data === 'forbidden' ? 'GitHub refused.' : undefined) });
    expect(failure).toHaveBeenCalledWith('GitHub refused.');
    expect(success).not.toHaveBeenCalled();
    await run({ mutationFn: async () => 'fine', success: 'Done.', rejected: (data) => (data === 'forbidden' ? 'GitHub refused.' : undefined) });
    expect(success).toHaveBeenCalledWith('Done.');
});

test('inlineError suppresses duplicate error toasts when a form renders its own error, while keeping success toasts', async () => {
    const seen: string[] = [];
    await expect(
        run({
            mutationFn: async () => {
                throw new Error('Invalid domain.');
            },
            inlineError: true,
            onError: (error) => void seen.push(error.message),
        })
    ).rejects.toThrow('Invalid domain.');
    await run({
        mutationFn: async () => 'forbidden',
        inlineError: true,
        rejected: (data) => (data === 'forbidden' ? 'GitHub refused.' : undefined),
    });
    expect(failure).not.toHaveBeenCalled();
    expect(seen).toEqual(['Invalid domain.']);
    await run({ mutationFn: async () => 'ok', inlineError: true, success: 'Saved.' });
    expect(success).toHaveBeenCalledWith('Saved.');
});
