import { z } from 'zod';

export const setupCodeExample = 'K7QF-2MXP-9VDA';
export const minimumPassword = 12;

export const signInSchema = z.object({ password: z.string() });

export const claimSchema = z
    .object({
        code: z
            .string()
            .trim()
            .regex(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/i, `Enter the code as shown in the logs, like ${setupCodeExample}.`),
        password: z.string().min(minimumPassword, `Use at least ${minimumPassword} characters.`),
        confirmation: z.string(),
    })
    .refine((claim) => claim.password === claim.confirmation, { path: ['confirmation'], message: 'The passwords do not match.' });
