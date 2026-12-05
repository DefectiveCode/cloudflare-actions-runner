import type { ComponentProps, ReactNode } from 'react';
import { Progress as ProgressPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function Progress({
    className,
    indicatorClassName,
    value,
    children,
    ...props
}: ComponentProps<typeof ProgressPrimitive.Root> & { indicatorClassName?: string }): ReactNode {
    return (
        <ProgressPrimitive.Root data-slot="progress" value={value} asChild {...props}>
            <span className={cn('bg-muted relative block h-1.5 w-full overflow-hidden rounded-full', className)}>
                <ProgressPrimitive.Indicator data-slot="progress-indicator" asChild>
                    <span className={cn('bg-primary block h-full rounded-full', indicatorClassName)} style={{ width: `${value ?? 0}%` }}>
                        {children}
                    </span>
                </ProgressPrimitive.Indicator>
            </span>
        </ProgressPrimitive.Root>
    );
}

export { Progress };
