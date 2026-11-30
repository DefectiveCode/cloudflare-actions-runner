import { useSyncExternalStore } from 'react';
import { z } from 'zod';

export const limitFields = [
    { name: 'concurrent', label: 'Concurrent runners', max: 8, hint: 'Runner slots available at the same time.' },
    { name: 'unclaimed', label: 'Unclaimed timeout (minutes)', max: 120, hint: 'Time allowed for a launched runner to pick up a job.' },
    { name: 'lifetime', label: 'Maximum lifetime (minutes)', max: 120, hint: 'Total time from launch, including startup and execution.' },
] as const;

const bounded = (max: number) => z.coerce.number().int().min(1).max(max);

export const limitsSchema = z
    .object({ concurrent: bounded(8), unclaimed: bounded(120), lifetime: bounded(120) })
    .refine((limits) => limits.unclaimed <= limits.lifetime, {
        path: ['unclaimed'],
        message: 'Unclaimed timeout must not exceed maximum lifetime.',
    });

export type Limits = z.infer<typeof limitsSchema>;

const defaults: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60 };
const key = 'cloudflare-actions-runner:preview:limits';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function saveLimits(limits: Limits): void {
    localStorage.setItem(key, new URLSearchParams(Object.entries(limits).map(([name, value]) => [name, String(value)])).toString());
    listeners.forEach((listener) => listener());
}

export function useLimits(): Limits {
    const stored = useSyncExternalStore(
        subscribe,
        () => localStorage.getItem(key) ?? '',
        () => ''
    );
    const parsed = limitsSchema.safeParse(Object.fromEntries(new URLSearchParams(stored)));
    return parsed.success ? parsed.data : defaults;
}
