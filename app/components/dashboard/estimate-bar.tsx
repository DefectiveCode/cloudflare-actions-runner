import type { ReactNode } from 'react';
import { useTapToggle } from '~/components/dashboard/job-field';
import { Progress } from '~/components/ui/progress';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { progressText, type Progress as JobProgress } from '~/lib/estimate';
import { cn } from '~/lib/utils';

const hatched = 'bg-[repeating-linear-gradient(45deg,color-mix(in_srgb,var(--muted-foreground)_45%,transparent)_0_2px,var(--muted)_2px_6px)]';

function Learning({ progress, className }: { progress: JobProgress; className?: string }): ReactNode {
    const tap = useTapToggle();
    const text = progressText(progress);
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    aria-label={text}
                    className={cn('pointer-events-auto block h-1.5 w-full cursor-help rounded-full', hatched, className)}
                    {...tap.triggerProps}
                />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{text}</TooltipContent>
        </Tooltip>
    );
}

export function EstimateBar({ progress, className }: { progress: JobProgress; className?: string }): ReactNode {
    if (progress.kind === 'learning') return <Learning progress={progress} className={className} />;
    const over = progress.kind === 'over';
    return (
        <Progress
            value={over ? 100 : progress.percent}
            aria-label={progressText(progress)}
            data-progress={progress.kind}
            className={className}
            indicatorClassName={over ? 'bg-muted-foreground/45' : 'transition-[width] duration-1000 ease-linear motion-reduce:transition-none'}
        />
    );
}
