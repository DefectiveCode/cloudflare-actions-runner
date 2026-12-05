import { hashKey, QueryClient, type QueryKey } from '@tanstack/react-query';
import { isUpdating } from '../updating';

export const blockedMessage = 'Playground: nothing is sent.';

export type Answers = readonly (readonly [QueryKey, unknown])[];

const pending = () => new Promise<never>(() => {});

export function fixtureClient(answers: Answers, fallback: (key: QueryKey) => unknown = () => undefined) {
    const client = new QueryClient();
    const known = new Map(answers.map(([key, value]) => [hashKey(key), value]));
    const answer = async (key: QueryKey) => {
        const value = known.has(hashKey(key)) ? known.get(hashKey(key)) : fallback(key);
        if (value instanceof Error) throw value;
        return value === undefined ? pending() : value;
    };
    const queries = client.defaultQueryOptions.bind(client);
    client.defaultQueryOptions = ((options) => {
        const defaulted = queries(options);
        return Object.assign(defaulted, {
            queryFn: () => answer(defaulted.queryKey),
            retry: (_: number, error: unknown) => isUpdating(error),
            retryDelay: 2 ** 30,
            refetchInterval: false,
            staleTime: Number.POSITIVE_INFINITY,
            gcTime: Number.POSITIVE_INFINITY,
        });
    }) as QueryClient['defaultQueryOptions'];
    const mutations = client.defaultMutationOptions.bind(client);
    client.defaultMutationOptions = ((options) =>
        Object.assign(mutations(options), {
            mutationFn: () => Promise.reject(new Error(blockedMessage)),
            retry: false,
        })) as QueryClient['defaultMutationOptions'];
    for (const [key, value] of answers) if (!(value instanceof Error) && value !== undefined) client.setQueryData(key, value);
    return client;
}
