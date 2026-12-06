import type { ReactNode } from 'react';
import { WarningCard } from '~/components/dashboard/warning-card';
import { money, spendingWarning, type Spending } from '~/lib/activity';
import { useDates } from '~/lib/dates';

export function SpendingBanner({ spending }: { spending: Spending | null }): ReactNode {
    const { dateTime } = useDates();
    if (!spending || spending.spent < spending.cap * spendingWarning) return null;
    const { cap, spent, resetsAt } = spending;
    const reached = spent >= cap;
    return (
        <WarningCard role={reached ? 'alert' : 'status'}>
            {reached
                ? `Spending cap reached — new jobs wait until ${dateTime(resetsAt)} or until you raise the cap.`
                : `Spending cap warning: this month’s estimated cost is ${money(spent)} of your ${money(cap)} cap.`}
        </WarningCard>
    );
}
