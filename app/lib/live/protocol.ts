export type LiveKey = readonly (string | number)[];

export type Invalidation = Readonly<{ v: 1; type: 'invalidate'; keys: readonly LiveKey[]; at: number }>;

export const sessionKey = ['session'] as const;
export const everyKey = [] as const;
export const signedOutMessage = 'signed-out';
export const sessionEnded = 1008;

export const encodeInvalidation = (keys: readonly LiveKey[], at: number) =>
    JSON.stringify({ v: 1, type: 'invalidate', keys, at } satisfies Invalidation);

export function decodeInvalidation(data: string): Invalidation | null {
    if (!data.startsWith('{')) return null;
    const message = JSON.parse(data);
    return message.v === 1 && message.type === 'invalidate' ? message : null;
}
