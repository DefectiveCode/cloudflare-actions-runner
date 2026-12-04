import type { ReactNode } from 'react';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { money, spendingWarning, type Spending } from '~/lib/activity';
import { useDates } from '~/lib/dates';

export function SpendingBanner({ spending }: { spending: Spending | null }): ReactNode {
    const { dateTime } = useDates();
    if (!spending || spending.spent < spending.cap * spendingWarning) return null;
    const { cap, spent, resetsAt } = spending;
    const reached = spent >= cap;
    return (
        <Card
            role={reached ? 'alert' : 'status'}
            className="bg-warning-surface text-warning flex-row items-baseline gap-2.5 px-4 py-3 text-sm sm:px-5"
        >
            <Icon name="circle-info" size={14} className="shrink-0" />
            <p>
                {reached
                    ? `Spending cap reached — new jobs wait until ${dateTime(resetsAt)} or until you raise the cap.`
                    : `Spending cap warning: this month’s estimated cost is ${money(spent)} of your ${money(cap)} cap.`}
            </p>
        </Card>
    );
}
