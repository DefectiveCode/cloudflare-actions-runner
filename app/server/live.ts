import { uniqBy } from 'es-toolkit';
import { encodeInvalidation, everyKey, sessionKey, type LiveKey } from '../lib/live/protocol';

export type Audience = 'everyone' | 'admins' | Readonly<{ users: readonly string[] }>;

export type Recipient = Readonly<{ userId: string; role: string; send: (data: string) => void }>;

type Options = {
    recipients: () => readonly Recipient[];
    windows?: Readonly<Record<string, number>>;
};

type Pending<Key> = { audience: Audience; key: Key };

const defaultWindowMs = 100;
const keyCap = 20;

const reaches = (audience: Audience, { userId, role }: Recipient) =>
    audience === 'everyone' || (audience === 'admins' ? role === 'admin' : audience.users.includes(userId));

function collapsed(keys: readonly LiveKey[]) {
    if (keys.length <= keyCap) return keys;
    return [everyKey, ...keys.filter(([head]) => head === sessionKey[0])];
}

export const noPublish = (_reason: string) => {};

export function createPublisher<Key extends LiveKey>({ recipients, windows = {} }: Options) {
    const buckets = new Map<number, Map<string, Pending<Key>>>();

    function flush(windowMs: number) {
        const pending = [...buckets.get(windowMs)!.values()];
        buckets.delete(windowMs);
        const at = Date.now();
        for (const recipient of recipients()) {
            const keys = uniqBy(
                pending.filter(({ audience }) => reaches(audience, recipient)).map(({ key }) => key),
                (key) => JSON.stringify(key)
            );
            if (keys.length) recipient.send(encodeInvalidation(collapsed(keys), at));
        }
    }

    return (keys: readonly Key[], audience: Audience) => {
        for (const key of keys) {
            const windowMs = windows[key[0]] ?? defaultWindowMs;
            let bucket = buckets.get(windowMs);
            if (!bucket) {
                buckets.set(windowMs, (bucket = new Map()));
                setTimeout(() => flush(windowMs), windowMs);
            }
            bucket.set(JSON.stringify([audience, key]), { audience, key });
        }
    };
}
