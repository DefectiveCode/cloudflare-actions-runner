import { attempt } from 'es-toolkit';
import { z } from 'zod';

const liveKey = z.array(z.union([z.string(), z.number()])).readonly();

const invalidation = z.object({ v: z.literal(1), type: z.literal('invalidate'), keys: z.array(liveKey).readonly(), at: z.number() });

export type LiveKey = z.infer<typeof liveKey>;

export type Invalidation = Readonly<z.infer<typeof invalidation>>;

export const sessionKey = ['session'] as const;
export const everyKey = [] as const;
export const signedOutMessage = 'signed-out';
export const sessionEnded = 1008;

export const encodeInvalidation = (keys: readonly LiveKey[], at: number) =>
    JSON.stringify({ v: 1, type: 'invalidate', keys, at } satisfies Invalidation);

export function decodeInvalidation(data: string): Invalidation | null {
    const [, message] = attempt(() => JSON.parse(data));
    return invalidation.safeParse(message).data ?? null;
}
