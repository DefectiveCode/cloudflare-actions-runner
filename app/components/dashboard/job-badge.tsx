import type { ReactNode } from 'react';
import { Badge } from '~/components/ui/badge';
import { cn } from '~/lib/utils';
import type { Result } from '~/lib/activity';

const tones: Record<Result | 'Failed', string> = {
    Failed: 'bg-destructive/10 text-destructive',
    Succeeded: 'bg-success-surface text-success',
    'Job failed': 'bg-destructive/10 text-destructive',
    'Runner problem': 'bg-warning-surface text-warning',
    Canceled: '',
    Running: 'bg-success-surface text-success',
    Queued: '',
};

export function JobBadge({ result }: { result: Result | 'Failed' }): ReactNode {
    return (
        <Badge variant="secondary" className={cn('rounded-full px-2.5 py-1', tones[result])}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {result}
        </Badge>
    );
}
