import { useSyncExternalStore } from 'react';
import { z } from 'zod';

const concurrent = { name: 'concurrent', label: 'Concurrent runners', max: 8, hint: 'Runner slots available at the same time.' } as const;
const unclaimed = {
    name: 'unclaimed',
    label: 'Unclaimed timeout (minutes)',
    max: 120,
    hint: 'Time allowed for a launched runner to pick up a job.',
} as const;
const lifetime = {
    name: 'lifetime',
    label: 'Maximum lifetime (minutes)',
    max: 120,
    hint: 'Total time from launch, including startup and execution.',
} as const;

export const limitFields = [concurrent, unclaimed, lifetime];
export const minimumLimit = 1;

const bounded = ({ max }: { max: number }) => z.coerce.number().int().min(minimumLimit).max(max);

export const limitsSchema = z
    .object({ concurrent: bounded(concurrent), unclaimed: bounded(unclaimed), lifetime: bounded(lifetime) })
    .refine((limits) => limits.unclaimed <= limits.lifetime, {
        path: ['unclaimed'],
        message: 'Unclaimed timeout must not exceed maximum lifetime.',
    });

export type Limits = z.infer<typeof limitsSchema>;

export const releaseLimits: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60 };

const key = 'cloudflare-actions-runner:installation:limits';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function saveLimits(limits: Limits): void {
    localStorage.setItem(key, new URLSearchParams(Object.entries(limits).map(([name, value]) => [name, String(value)])).toString());
    listeners.forEach((listener) => listener());
}

export function useLimits(defaults: Limits): Limits {
    const stored = useSyncExternalStore(
        subscribe,
        () => localStorage.getItem(key) ?? '',
        () => ''
    );
    const parsed = limitsSchema.safeParse(Object.fromEntries(new URLSearchParams(stored)));
    return parsed.success ? parsed.data : defaults;
}
