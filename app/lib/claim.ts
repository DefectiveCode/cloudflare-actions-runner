import { z } from 'zod';

export const setupCodeExample = 'K7QF-2MXP-9VDA';

export const claimSchema = z.object({
    code: z
        .string()
        .trim()
        .regex(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/i, `Enter the code as shown in the logs, like ${setupCodeExample}.`),
});
