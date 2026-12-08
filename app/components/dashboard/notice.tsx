import type { ComponentProps, ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Icon, type IconName } from '~/components/ui/icon';
import { cn } from '~/lib/utils';

export function Notice({ icon = 'circle-info', className, children, ...props }: ComponentProps<typeof Card> & { icon?: IconName }): ReactNode {
    return (
        <Card className={cn('flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5', className)} {...props}>
            <Icon name={icon} size={14} className="shrink-0" />
            {children}
        </Card>
    );
}

type WarningCardProps = { role?: 'alert' | 'status'; destructive?: boolean; children: ReactNode };

export function WarningCard({ role = 'alert', destructive = false, children }: WarningCardProps): ReactNode {
    return (
        <Notice
            role={role}
            icon={destructive ? 'triangle-exclamation' : 'circle-info'}
            className={destructive ? 'bg-danger-surface text-destructive' : 'bg-warning-surface text-warning'}
        >
            <p>{children}</p>
        </Notice>
    );
}
