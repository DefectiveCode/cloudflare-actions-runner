import type { ComponentProps, ReactNode } from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function Popover(props: ComponentProps<typeof PopoverPrimitive.Root>): ReactNode {
    return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}
function PopoverTrigger(props: ComponentProps<typeof PopoverPrimitive.Trigger>): ReactNode {
    return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}
function PopoverContent({ className, align = 'start', sideOffset = 4, ...props }: ComponentProps<typeof PopoverPrimitive.Content>): ReactNode {
    return (
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
                data-slot="popover-content"
                align={align}
                sideOffset={sideOffset}
                className={cn('bg-popover text-popover-foreground shadow-float z-50 w-72 rounded-md border outline-none', className)}
                {...props}
            />
        </PopoverPrimitive.Portal>
    );
}

export { Popover, PopoverTrigger, PopoverContent };
