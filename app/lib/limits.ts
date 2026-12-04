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

export const forks = {
    name: 'forks',
    label: 'Allow runs from forked pull requests',
    help: 'Forks run untrusted code on your Cloudflare account, and GitHub recommends not using self-hosted runners for public repositories. While this is off, jobs from forked pull requests never get a runner, so GitHub keeps them queued until it fails them after 24 hours. On public repositories, also require approval for outside contributors’ workflows in GitHub, because a fork can name another run’s label.',
    approvalDocs:
        'https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories',
} as const;

export const spendingCap = {
    name: 'spendingCap',
    label: 'Monthly spending cap (USD)',
    hint: 'Optional, greater than 0. Leave empty for no cap.',
    help: 'Once this month’s estimated cost reaches the cap, no new runners launch; running jobs finish and queued jobs wait. Uses the dashboard’s prices, counting each runner’s running time inside the month. Months start at 00:00 UTC on the 1st. An estimate, not your Cloudflare invoice.',
} as const;

export const limitsIntro = 'Caps on what can run, and for how long. Changes apply to new runners.';

export const limitFields = [concurrent, unclaimed, lifetime, retries];

const checked = z.preprocess((value) => value === true || value === 'on', z.boolean());

const optionalAmount = z.preprocess(
    (value) => (value === undefined || value === '' ? null : value),
    z.coerce.number().positive('Enter an amount greater than 0, or leave it empty.').nullable()
);

const atLeast = ({ min }: { min: number }) => z.union([z.number(), z.string().trim().min(1).transform(Number)]).pipe(z.number().int().min(min));

export const limitsSchema = z
    .object({
        concurrent: atLeast(concurrent),
        unclaimed: atLeast(unclaimed),
        lifetime: atLeast(lifetime),
        retries: atLeast(retries),
        forks: checked,
        spendingCap: optionalAmount,
    })
    .refine((limits) => limits.unclaimed <= limits.lifetime, {
        path: ['unclaimed'],
        message: 'Unclaimed timeout must not exceed maximum lifetime.',
    });

export type Limits = z.infer<typeof limitsSchema>;

export const releaseLimits: Limits = { concurrent: 2, unclaimed: 5, lifetime: 60, retries: 3, forks: false, spendingCap: null };
