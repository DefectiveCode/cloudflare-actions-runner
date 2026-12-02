import type { ComponentProps, ReactNode } from 'react';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive.Root>): ReactNode {
    return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}
function AlertDialogTrigger(props: ComponentProps<typeof AlertDialogPrimitive.Trigger>): ReactNode {
    return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}
function AlertDialogCancel(props: ComponentProps<typeof AlertDialogPrimitive.Cancel>): ReactNode {
    return <AlertDialogPrimitive.Cancel data-slot="alert-dialog-cancel" {...props} />;
}
function AlertDialogContent({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Content>): ReactNode {
    return (
        <AlertDialogPrimitive.Portal>
            <AlertDialogPrimitive.Overlay data-slot="alert-dialog-overlay" className="fixed inset-0 z-50 bg-black/50" />
            <AlertDialogPrimitive.Content
                data-slot="alert-dialog-content"
                className={cn(
                    'bg-background fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-float outline-none sm:max-w-lg',
                    className
                )}
                {...props}
            />
        </AlertDialogPrimitive.Portal>
    );
}
function AlertDialogTitle({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>): ReactNode {
    return <AlertDialogPrimitive.Title data-slot="alert-dialog-title" className={cn('text-lg leading-none font-semibold', className)} {...props} />;
}
function AlertDialogDescription({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>): ReactNode {
    return (
        <AlertDialogPrimitive.Description
            data-slot="alert-dialog-description"
            className={cn('text-muted-foreground text-sm', className)}
            {...props}
        />
    );
}
export { AlertDialog, AlertDialogTrigger, AlertDialogCancel, AlertDialogContent, AlertDialogTitle, AlertDialogDescription };
