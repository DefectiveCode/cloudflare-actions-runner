import type { ComponentProps, ReactNode } from 'react';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function RadioGroup({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Root>): ReactNode {
    return <RadioGroupPrimitive.Root data-slot="radio-group" className={cn('group/radio grid gap-2', className)} {...props} />;
}

function RadioGroupItem({ className, children, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>): ReactNode {
    return (
        <RadioGroupPrimitive.Item
            data-slot="radio-group-item"
            className={cn(
                'border-input text-primary shadow-xs aria-invalid:border-destructive group-aria-invalid/radio:border-destructive focus-visible:ring-ring data-[state=checked]:border-primary aspect-square h-4 w-4 shrink-0 cursor-pointer rounded-full border focus-visible:ring-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                className
            )}
            {...props}
        >
            {children ?? (
                <RadioGroupPrimitive.Indicator className="grid place-content-center">
                    <span className="bg-primary h-2 w-2 rounded-full" />
                </RadioGroupPrimitive.Indicator>
            )}
        </RadioGroupPrimitive.Item>
    );
}

export { RadioGroup, RadioGroupItem };
