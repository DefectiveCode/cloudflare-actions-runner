import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

export function StatusDot({ className, ping = false }: { className: string; ping?: boolean }): ReactNode {
    return (
        <span aria-hidden="true" className="relative mx-px flex size-2.5 shrink-0">
            {ping && <span className={cn('absolute inset-0 rounded-full motion-safe:animate-ping', className)} />}
            <span className={cn('relative size-full rounded-full', className)} />
        </span>
    );
}
