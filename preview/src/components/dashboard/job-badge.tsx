import type { ReactNode } from 'react';
import { Badge } from '~/components/ui/badge';
import { outcome } from '~/lib/jobs';
import { cn } from '~/lib/utils';
import type { Job } from '../../../proof';

export function JobBadge({ job }: { job: Job }): ReactNode {
    return (
        <Badge variant="secondary" className={cn('rounded-full px-2.5 py-1', job.conclusion === 'success' && 'bg-success-surface text-success')}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {outcome(job)}
        </Badge>
    );
}
