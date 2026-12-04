import type { ReactNode } from 'react';
import { WarningCard } from '~/components/dashboard/warning-card';

export function ResetOwnerWarning(): ReactNode {
    return (
        <WarningCard>
            <code className="font-mono">RESET_OWNER</code> is still set. Remove it from the Worker's variables, or the next deploy will reset the
            owner again.
        </WarningCard>
    );
}
