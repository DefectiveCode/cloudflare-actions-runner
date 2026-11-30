import type { ReactNode } from 'react';
import { useTapToggle } from '~/components/dashboard/job-field';
import { Button } from '~/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

export const reason = 'Container stop time not recorded';

export function EstimatedCost({ className }: { className?: string }): ReactNode {
    const tap = useTapToggle();
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Estimated cost unavailable. ${reason}`}
                    className={cn('font-mono', className)}
                    {...tap.triggerProps}
                >
                    —
                </Button>
            </TooltipTrigger>
            <TooltipContent className="w-auto px-3 py-2 text-xs">{reason}</TooltipContent>
        </Tooltip>
    );
}
