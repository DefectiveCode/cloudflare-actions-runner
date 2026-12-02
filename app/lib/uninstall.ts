import { z } from 'zod';

export const uninstallWord = 'uninstall';

export const uninstallSchema = z.object({
    confirmation: z.string().refine((value) => value === uninstallWord, `Type ${uninstallWord} to confirm.`),
});
