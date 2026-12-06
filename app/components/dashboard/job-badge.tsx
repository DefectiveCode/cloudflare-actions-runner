import type { ReactNode } from 'react';
import { Badge } from '~/components/ui/badge';
import { cn } from '~/lib/utils';
import type { Result } from '~/lib/activity';

const tones: Record<Result | 'Failed', string> = {
    Failed: 'bg-danger-surface text-destructive',
    Succeeded: 'bg-success-surface text-success',
    'Job failed': 'bg-danger-surface text-destructive',
    'Runner problem': 'bg-problems-surface text-chart-problems',
    Canceled: '',
    Running: 'bg-info-surface text-info',
    Queued: '',
};

export function JobBadge({ result, compact = false }: { result: Result | 'Failed'; compact?: boolean }): ReactNode {
    return (
        <Badge variant="secondary" className={cn(compact ? 'px-1.5 py-0 text-[11px]' : 'px-2.5 py-1', tones[result])}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {result}
        </Badge>
    );
}
