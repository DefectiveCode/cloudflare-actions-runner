import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

export function Logo({ className = '' }: { className?: string }): ReactNode {
    return (
        <picture className={cn('block w-full', className)}>
            <source media="(prefers-reduced-motion: reduce)" srcSet="/defective-code-still.png" />
            <img className="h-auto w-full" src="/defective-code.webp" width="1177" height="269" alt="Defective Code" />
        </picture>
    );
}
