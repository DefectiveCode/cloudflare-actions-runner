import type { ReactNode } from 'react';
import { useTapToggle } from '~/components/dashboard/job-field';
import { Progress } from '~/components/ui/progress';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { progressText, type Progress as JobProgress } from '~/lib/estimate';
import { cn } from '~/lib/utils';

const ticking = 'transition-[width] duration-1000 ease-linear motion-reduce:transition-none';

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
    return (
        <Progress
            value={progress.kind === 'over' ? 100 : progress.percent}
            aria-label={progressText(progress)}
            data-progress={progress.kind}
            className={className}
            indicatorClassName={progress.kind === 'over' ? 'flex' : ticking}
        >
            {progress.kind === 'over' && (
                <>
                    <span
                        data-segment="usual"
                        className={cn('bg-primary h-full', ticking)}
                        style={{ width: `${(progress.expected / progress.elapsed) * 100}%` }}
                    />
                    <span data-segment="over" className="bg-warning border-card h-full min-w-1.5 flex-1 border-l-2" />
                </>
            )}
        </Progress>
    );
}
