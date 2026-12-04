import { z } from 'zod';

const concurrent = {
    name: 'concurrent',
    label: 'Concurrent runners',
    min: 1,
    hint: 'Runner slots available at the same time. Your Cloudflare account’s container limits also apply.',
} as const;
const unclaimed = {
    name: 'unclaimed',
    label: 'Unclaimed timeout (minutes)',
    min: 1,
    hint: 'Time allowed for a launched runner to pick up a job. It cannot exceed the maximum lifetime.',
} as const;
const lifetime = {
    name: 'lifetime',
    label: 'Maximum lifetime (minutes)',
    min: 1,
    hint: 'Total time from launch, including startup and execution.',
} as const;
const retries = {
    name: 'retries',
    label: 'Retries',
    min: 0,
    hint: 'Replacement attempts when a runner fails before picking up a job.',
} as const;

export const limitsIntro = 'Caps on what can run, and for how long. Changes apply to new runners.';

export const limitFields = [concurrent, unclaimed, lifetime, retries];

const atLeast = ({ min }: { min: number }) => z.union([z.number(), z.string().trim().min(1).transform(Number)]).pipe(z.number().int().min(min));

export const limitsSchema = z
    .object({ concurrent: atLeast(concurrent), unclaimed: atLeast(unclaimed), lifetime: atLeast(lifetime), retries: atLeast(retries) })
    .refine((limits) => limits.unclaimed <= limits.lifetime, {
        path: ['unclaimed'],
        message: 'Unclaimed timeout must not exceed maximum lifetime.',
    });

export type Limits = z.infer<typeof limitsSchema>;

export const releaseLimits: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3 };
