import type { ComponentProps, ReactNode } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { cn } from '~/lib/utils';
import { Dialog, DialogTitle, DialogDescription, DialogContent } from './dialog';
import { Icon } from './icon';

function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>): ReactNode {
    return (
        <CommandPrimitive
            data-slot="command"
            className={cn('bg-popover text-popover-foreground flex h-full w-full flex-col overflow-hidden rounded-md', className)}
            {...props}
        />
    );
}
function CommandDialog({
    children,
    title = 'Command Palette',
    commandProps,
    contentProps,
    ...props
}: ComponentProps<typeof Dialog> & {
    title?: string;
    commandProps?: ComponentProps<typeof Command>;
    contentProps?: ComponentProps<typeof DialogContent>;
}): ReactNode {
    return (
        <Dialog {...props}>
            <DialogContent showCloseButton={false} className="overflow-hidden p-0" {...contentProps}>
                <DialogTitle className="sr-only">{title}</DialogTitle>
                <DialogDescription className="sr-only">Search jobs by branch, pull request, repository, job name or commit.</DialogDescription>
                <Command
                    className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-input]]:h-12"
                    {...commandProps}
                >
                    {children}
                </Command>
            </DialogContent>
        </Dialog>
    );
}
function CommandInput({ className, ...props }: ComponentProps<typeof CommandPrimitive.Input>): ReactNode {
    return (
        <div data-slot="command-input-wrapper" className="flex items-center gap-2 border-b px-3">
            <Icon name="search" className="opacity-50" />
            <CommandPrimitive.Input
                data-slot="command-input"
                className={cn(
                    'placeholder:text-muted-foreground flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none disabled:opacity-50',
                    className
                )}
                {...props}
            />
        </div>
    );
}
function CommandList({ className, ...props }: ComponentProps<typeof CommandPrimitive.List>): ReactNode {
    return (
        <CommandPrimitive.List
            data-slot="command-list"
            className={cn('max-h-96 scroll-py-1 overflow-x-hidden overflow-y-auto', className)}
            {...props}
        />
    );
}
function CommandEmpty(props: ComponentProps<typeof CommandPrimitive.Empty>): ReactNode {
    return <CommandPrimitive.Empty data-slot="command-empty" className="py-6 text-center text-sm" {...props} />;
}
function CommandLoading(props: ComponentProps<typeof CommandPrimitive.Loading>): ReactNode {
    return <CommandPrimitive.Loading data-slot="command-loading" className="py-6 text-center text-sm" {...props} />;
}
function CommandGroup({ className, ...props }: ComponentProps<typeof CommandPrimitive.Group>): ReactNode {
    return (
        <CommandPrimitive.Group
            data-slot="command-group"
            className={cn(
                'text-foreground [&_[cmdk-group-heading]]:text-muted-foreground overflow-hidden p-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium',
                className
            )}
            {...props}
        />
    );
}
function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>): ReactNode {
    return (
        <CommandPrimitive.Item
            data-slot="command-item"
            className={cn(
                'data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground relative flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
                className
            )}
            {...props}
        />
    );
}
function CommandSeparator({ className, ...props }: ComponentProps<typeof CommandPrimitive.Separator>): ReactNode {
    return <CommandPrimitive.Separator data-slot="command-separator" className={cn('bg-border -mx-1 h-px', className)} {...props} />;
}
export { Command, CommandDialog, CommandInput, CommandList, CommandEmpty, CommandLoading, CommandGroup, CommandItem, CommandSeparator };
