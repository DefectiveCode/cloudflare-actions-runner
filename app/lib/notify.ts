import { useMutation, type UseMutationOptions } from '@tanstack/react-query';
import { toast } from 'sonner';

export type Success<Data, Variables> = string | ((data: Data, variables: Variables) => string | undefined);

export type NotifiedOptions<Data, Variables> = UseMutationOptions<Data, Error, Variables> & {
    success?: Success<Data, Variables>;
    rejected?: (data: Data, variables: Variables) => string | undefined;
    inlineError?: boolean;
};

export function notifyingOptions<Data, Variables>({
    success,
    rejected,
    inlineError = false,
    ...options
}: NotifiedOptions<Data, Variables>): UseMutationOptions<Data, Error, Variables> {
    return {
        ...options,
        onSuccess: async (...args) => {
            await options.onSuccess?.(...args);
            const [data, variables] = args;
            const refusal = rejected?.(data, variables);
            if (refusal) {
                if (!inlineError) toast.error(refusal);
                return;
            }
            const message = typeof success === 'function' ? success(data, variables) : success;
            if (message) toast.success(message);
        },
        onError: async (...args) => {
            if (!inlineError) toast.error(args[0].message);
            await options.onError?.(...args);
        },
    };
}

export function useNotifiedMutation<Data = unknown, Variables = void>(options: NotifiedOptions<Data, Variables>) {
    return useMutation(notifyingOptions(options));
}
