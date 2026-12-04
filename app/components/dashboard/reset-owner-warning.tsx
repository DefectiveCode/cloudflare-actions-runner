import type { ReactNode } from 'react';
import { Notice } from '~/components/dashboard/notice';

export function ResetOwnerWarning(): ReactNode {
    return (
        <Notice role="alert" className="bg-warning-surface text-warning">
            <p>
                <code className="font-mono">RESET_OWNER</code> is still set. Remove it from the Worker's variables, or the next deploy will reset the
                owner again.
            </p>
        </Notice>
    );
}
