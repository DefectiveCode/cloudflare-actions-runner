import type { ComponentProps, ReactNode } from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { Icon } from '~/components/ui/icon';
import { cn } from '~/lib/utils';

const buttonVariants = cva(
    "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    {
        defaultVariants: { size: 'default', variant: 'default' },
        variants: {
            size: {
                icon: 'size-9',
                'icon-sm': 'size-8',
                'icon-lg': 'size-10',
                default: 'h-9 px-4 py-2 has-[>svg]:px-3',
                lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
                sm: 'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
                'icon-xs': "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
                xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
            },
            variant: {
                link: 'text-primary underline-offset-4 hover:underline',
                default: 'bg-primary text-primary-foreground hover:bg-primary/90',
                brand: 'bg-brand text-brand-contrast hover:bg-brand-hover font-semibold',
                secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
                ghost: 'hover:bg-accent hover:text-accent-foreground',
                'destructive-outline': 'border border-destructive text-destructive hover:bg-destructive/10',
                outline: 'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground',
                destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            },
        },
    }
);

function Button({
    className,
    asChild = false,
    size = 'default',
    variant = 'default',
    pending = false,
    pendingText,
    disabled,
    children,
    ...props
}: { asChild?: boolean; pending?: boolean; pendingText?: ReactNode } & ComponentProps<'button'> & VariantProps<typeof buttonVariants>): ReactNode {
    const Comp = asChild ? Slot.Root : 'button';
    return (
        <Comp
            data-size={size}
            data-slot="button"
            data-variant={variant}
            disabled={!asChild ? disabled || pending : disabled}
            aria-busy={pending || undefined}
            className={cn(buttonVariants({ size, variant, className }))}
            {...props}
        >
            {!asChild && pending ? (
                <>
                    <Icon name="spinner" size={14} spin />
                    {pendingText ?? children}
                </>
            ) : (
                children
            )}
        </Comp>
    );
}

export { Button, buttonVariants };
