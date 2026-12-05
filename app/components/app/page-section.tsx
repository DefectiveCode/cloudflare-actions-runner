import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

export function PageSection({ heading, className, children }: { heading: ReactNode; className?: string; children: ReactNode }): ReactNode {
    return (
        <section className={cn('flex flex-col gap-3', className)}>
            {heading}
            <div className="flex flex-col gap-4 sm:gap-5">{children}</div>
        </section>
    );
}
