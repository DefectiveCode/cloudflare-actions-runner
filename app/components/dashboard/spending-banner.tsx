import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { WarningCard } from '~/components/dashboard/notice';
import { spendingWarning, type Spending } from '~/lib/activity';
import { useDates } from '~/lib/dates';
import { spendingCap } from '~/lib/limits';
import { useIsAdmin } from '~/lib/member';
import { pages } from '~/lib/pages';
import { money } from '~/lib/format';

export function SpendingBanner({ spending }: { spending: Spending | null }): ReactNode {
    const { dateTime } = useDates();
    const admin = useIsAdmin();
    if (!spending || spending.spent < spending.cap * spendingWarning) return null;
    const { cap, spent, resetsAt } = spending;
    const reached = spent >= cap;
    return (
        <WarningCard role={reached ? 'alert' : 'status'} destructive={reached}>
            {reached ? (
                <>
                    {`Spending cap reached — new jobs wait until ${dateTime(resetsAt)} or until you `}
                    {admin ? (
                        <Link to={pages.limits.to} hash={spendingCap.name} className="underline underline-offset-4">
                            raise the cap
                        </Link>
                    ) : (
                        'raise the cap'
                    )}
                    .
                </>
            ) : (
                `Spending cap warning: this month’s estimated cost is ${money(spent)} of your ${money(cap)} cap.`
            )}
        </WarningCard>
    );
}
