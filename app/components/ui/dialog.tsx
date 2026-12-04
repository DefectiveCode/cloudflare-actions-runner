import type { ComponentProps, ReactNode } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';
import { Button } from './button';
import { Icon } from './icon';

function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>): ReactNode {
    return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}
function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>): ReactNode {
    return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}
function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>): ReactNode {
    return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}
function DialogPortal(props: ComponentProps<typeof DialogPrimitive.Portal>): ReactNode {
    return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}
function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>): ReactNode {
    return <DialogPrimitive.Overlay data-slot="dialog-overlay" className={cn('fixed inset-0 z-50 bg-black/50', className)} {...props} />;
}
function DialogContent({
    children,
    className,
    showCloseButton = true,
    ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { showCloseButton?: boolean }): ReactNode {
    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
                data-slot="dialog-content"
                className={cn(
                    'bg-background fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-float outline-none sm:max-w-lg',
                    className
                )}
                {...props}
            >
                {children}
                {showCloseButton && (
                    <DialogClose asChild>
                        <Button variant="ghost" size="icon" className="absolute top-2 right-2" aria-label="Close">
                            <Icon name="xmark" />
                        </Button>
                    </DialogClose>
                )}
            </DialogPrimitive.Content>
        </DialogPortal>
    );
}
function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>): ReactNode {
    return <DialogPrimitive.Title data-slot="dialog-title" className={cn('text-lg leading-none font-semibold', className)} {...props} />;
}
function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>): ReactNode {
    return <DialogPrimitive.Description data-slot="dialog-description" className={cn('text-muted-foreground text-sm', className)} {...props} />;
}
export { Dialog, DialogTrigger, DialogClose, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription };
