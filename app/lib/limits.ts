import { z } from 'zod';

const concurrent = { name: 'concurrent', label: 'Concurrent runners', min: 1, max: 8, hint: 'Runner slots available at the same time.' } as const;
const unclaimed = {
    name: 'unclaimed',
    label: 'Unclaimed timeout (minutes)',
    min: 1,
    max: 120,
    hint: 'Time allowed for a launched runner to pick up a job.',
} as const;
const lifetime = {
    name: 'lifetime',
    label: 'Maximum lifetime (minutes)',
    min: 1,
    max: 120,
    hint: 'Total time from launch, including startup and execution.',
} as const;
const retries = {
    name: 'retries',
    label: 'Retries',
    min: 0,
    max: 10,
    hint: 'Replacement attempts when a runner fails before picking up a job.',
} as const;

export const limitFields = [concurrent, unclaimed, lifetime, retries];

const bounded = ({ min, max }: { min: number; max: number }) =>
    z.union([z.number(), z.string().trim().min(1).transform(Number)]).pipe(z.number().int().min(min).max(max));

export const limitsSchema = z
    .object({ concurrent: bounded(concurrent), unclaimed: bounded(unclaimed), lifetime: bounded(lifetime), retries: bounded(retries) })
    .refine((limits) => limits.unclaimed <= limits.lifetime, {
        path: ['unclaimed'],
        message: 'Unclaimed timeout must not exceed maximum lifetime.',
    });

export type Limits = z.infer<typeof limitsSchema>;

export const releaseLimits: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3 };
