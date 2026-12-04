import type { ComponentProps, ReactNode } from 'react';
import { Dialog as SheetPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';
import { Button } from './button';
import { Icon } from './icon';

function Sheet(props: ComponentProps<typeof SheetPrimitive.Root>): ReactNode {
    return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}
function SheetTrigger(props: ComponentProps<typeof SheetPrimitive.Trigger>): ReactNode {
    return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}
function SheetClose(props: ComponentProps<typeof SheetPrimitive.Close>): ReactNode {
    return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}
function SheetContent({ children, className, ...props }: ComponentProps<typeof SheetPrimitive.Content>): ReactNode {
    return (
        <SheetPrimitive.Portal>
            <SheetPrimitive.Overlay data-slot="sheet-overlay" className="fixed inset-0 z-50 bg-black/50" />
            <SheetPrimitive.Content
                data-slot="sheet-content"
                className={cn(
                    'bg-card shadow-float data-[state=open]:animate-in data-[state=open]:slide-in-from-right fixed inset-y-0 right-0 z-50 flex w-[min(20rem,85vw)] flex-col gap-3 overflow-y-auto overscroll-contain border-l p-4 outline-none',
                    className
                )}
                {...props}
            >
                {children}
                <SheetClose asChild>
                    <Button variant="ghost" size="icon-lg" className="absolute top-3 right-3" aria-label="Close menu">
                        <Icon name="xmark" />
                    </Button>
                </SheetClose>
            </SheetPrimitive.Content>
        </SheetPrimitive.Portal>
    );
}
function SheetTitle({ className, ...props }: ComponentProps<typeof SheetPrimitive.Title>): ReactNode {
    return <SheetPrimitive.Title data-slot="sheet-title" className={cn('text-base font-semibold', className)} {...props} />;
}
function SheetDescription({ className, ...props }: ComponentProps<typeof SheetPrimitive.Description>): ReactNode {
    return <SheetPrimitive.Description data-slot="sheet-description" className={cn('text-muted-foreground text-xs', className)} {...props} />;
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetTitle, SheetDescription };
