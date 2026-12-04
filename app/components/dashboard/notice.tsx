import type { ComponentProps, ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { cn } from '~/lib/utils';

export function Notice({ className, children, ...props }: ComponentProps<typeof Card>): ReactNode {
    return (
        <Card className={cn('flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5', className)} {...props}>
            <Icon name="circle-info" size={14} className="shrink-0" />
            {children}
        </Card>
    );
}

export function WarningCard({ role = 'alert', children }: { role?: 'alert' | 'status'; children: ReactNode }): ReactNode {
    return (
        <Notice role={role} className="bg-warning-surface text-warning">
            <p>{children}</p>
        </Notice>
    );
}
