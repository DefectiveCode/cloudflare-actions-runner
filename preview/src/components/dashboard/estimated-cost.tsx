import { useState, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

const reason = 'Container stop time not recorded';

export function EstimatedCost({ className }: { className?: string }): ReactNode {
    const [open, setOpen] = useState(false);
    return (
        <TooltipProvider>
            <Tooltip open={open} onOpenChange={setOpen}>
                <TooltipTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Estimated cost unavailable. ${reason}`}
                        className={cn('font-mono', className)}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                            event.preventDefault();
                            setOpen(true);
                        }}
                    >
                        —
                    </Button>
                </TooltipTrigger>
                <TooltipContent>{reason}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
