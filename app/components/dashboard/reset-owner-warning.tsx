import type { ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';

export function ResetOwnerWarning(): ReactNode {
    return (
        <Card role="alert" className="bg-warning-surface text-warning flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5">
            <Icon name="circle-info" size={14} className="shrink-0" />
            <p>
                <code className="font-mono">RESET_OWNER</code> is still set. Remove it from the Worker's variables, or the next deploy will reset the
                owner again.
            </p>
        </Card>
    );
}
