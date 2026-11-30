import type { ComponentProps, ReactNode } from 'react';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function ToggleGroup({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>): ReactNode {
    return <ToggleGroupPrimitive.Root data-slot="toggle-group" className={cn('bg-card inline-flex rounded-lg border p-0.5', className)} {...props} />;
}
function ToggleGroupItem({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>): ReactNode {
    return (
        <ToggleGroupPrimitive.Item
            data-slot="toggle-group-item"
            className={cn(
                'text-muted-foreground hover:bg-muted focus-visible:ring-ring/50 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground min-h-9 cursor-pointer rounded-md px-3 text-xs font-semibold outline-none focus-visible:ring-[3px]',
                className
            )}
            {...props}
        />
    );
}
export { ToggleGroup, ToggleGroupItem };
