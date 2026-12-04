import { z } from 'zod';

const concurrent = {
    name: 'concurrent',
    label: 'Concurrent runners',
    min: 1,
    hint: 'Most runners at once. Your Cloudflare container limits also apply.',
} as const;
const unclaimed = {
    name: 'unclaimed',
    label: 'Unclaimed timeout (minutes)',
    min: 1,
    hint: 'Time a new runner has to pick up a job. No longer than the maximum lifetime.',
} as const;
const lifetime = {
    name: 'lifetime',
    label: 'Maximum lifetime (minutes)',
    min: 1,
    hint: 'Total time from launch, startup included.',
} as const;
const retries = {
    name: 'retries',
    label: 'Retries',
    min: 0,
    hint: 'Replacements for a runner that fails before picking up a job.',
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
