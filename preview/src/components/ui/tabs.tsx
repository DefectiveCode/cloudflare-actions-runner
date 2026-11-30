import type { ComponentProps, ReactNode } from 'react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>): ReactNode {
    return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-2', className)} {...props} />;
}
function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>): ReactNode {
    return <TabsPrimitive.List data-slot="tabs-list" className={cn('text-muted-foreground flex gap-1', className)} {...props} />;
}
function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>): ReactNode {
    return (
        <TabsPrimitive.Trigger
            data-slot="tabs-trigger"
            className={cn(
                'focus-visible:ring-ring/50 data-[state=active]:bg-card data-[state=active]:text-foreground inline-flex cursor-pointer items-center justify-center gap-2 rounded-md border border-transparent px-2 py-2 text-sm font-medium transition-all focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[state=active]:border-border data-[state=active]:shadow-sm',
                className
            )}
            {...props}
        />
    );
}
function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>): ReactNode {
    return <TabsPrimitive.Content data-slot="tabs-content" className={cn('min-w-0 flex-1', className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
