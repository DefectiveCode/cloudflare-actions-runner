import { z } from 'zod';

export const uninstallWord = 'uninstall';

export const uninstallSchema = z.object({ confirmation: z.literal(uninstallWord) });
