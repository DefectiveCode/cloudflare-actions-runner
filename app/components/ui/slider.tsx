import type { ComponentProps, ReactNode } from 'react';
import { Slider as SliderPrimitive } from 'radix-ui';
import { cn } from '~/lib/utils';

function Slider({ className, ...props }: ComponentProps<typeof SliderPrimitive.Root>): ReactNode {
    return (
        <SliderPrimitive.Root
            data-slot="slider"
            className={cn('relative flex min-h-8 w-full cursor-pointer touch-none items-center select-none data-[disabled]:opacity-50', className)}
            {...props}
        >
            <SliderPrimitive.Track className="bg-muted relative h-1.5 w-full grow overflow-hidden rounded-full">
                <SliderPrimitive.Range className="bg-primary absolute h-full" />
            </SliderPrimitive.Track>
            <SliderPrimitive.Thumb
                aria-label={props['aria-label']}
                className="border-primary bg-card ring-ring/50 block size-4 shrink-0 rounded-full border shadow-sm focus-visible:ring-4 focus-visible:outline-hidden"
            />
        </SliderPrimitive.Root>
    );
}

export { Slider };
