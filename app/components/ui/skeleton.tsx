import type { ComponentProps, ReactNode } from 'react';
import { cn } from '~/lib/utils';

function Skeleton({ className, ...props }: ComponentProps<'div'>): ReactNode {
    return (
        <div
            data-slot="skeleton"
            aria-hidden="true"
            className={cn('bg-accent animate-pulse rounded-md motion-reduce:animate-none', className)}
            {...props}
        />
    );
}

export { Skeleton };
