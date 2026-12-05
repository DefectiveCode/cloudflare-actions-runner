import { uniqBy } from 'es-toolkit';
import { encodeInvalidation, everyKey, sessionKey, type LiveKey } from '../lib/live/protocol';

export type Audience = 'everyone' | 'admins' | Readonly<{ users: readonly string[] }>;

export type Recipient = Readonly<{ userId: string; role: string; send: (data: string) => void }>;

type Options = {
    recipients: () => readonly Recipient[];
    windows?: Readonly<Record<string, number>>;
};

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
    const pending = new Map<string, Key[]>();

    function flush(id: string, audience: Audience) {
        const keys = collapsed(uniqBy(pending.get(id)!, (key) => JSON.stringify(key)));
        pending.delete(id);
        const data = encodeInvalidation(keys, Date.now());
        for (const recipient of recipients()) if (reaches(audience, recipient)) recipient.send(data);
    }

    return (keys: readonly Key[], audience: Audience) => {
        for (const key of keys) {
            const windowMs = windows[key[0]] ?? defaultWindowMs;
            const id = JSON.stringify([audience, windowMs]);
            const batch = pending.get(id);
            if (batch) {
                batch.push(key);
                continue;
            }
            pending.set(id, [key]);
            setTimeout(() => flush(id, audience), windowMs);
        }
    };
}
