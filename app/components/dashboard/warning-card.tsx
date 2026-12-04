import type { ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';

export function WarningCard({ role = 'alert', children }: { role?: 'alert' | 'status'; children: ReactNode }): ReactNode {
    return (
        <Card role={role} className="bg-warning-surface text-warning flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5">
            <Icon name="circle-info" size={14} className="shrink-0" />
            <p>{children}</p>
        </Card>
    );
}
