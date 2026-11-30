import type { ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { cn } from '~/lib/utils';

export const reason = 'Container stop time not recorded';

export function EstimatedCost({ className }: { className?: string }): ReactNode {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Estimated cost unavailable. ${reason}`}
                    className={cn('font-mono', className)}
                >
                    —
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto px-3 py-2 text-xs">{reason}</PopoverContent>
        </Popover>
    );
}
