import { useState, type ReactNode } from 'react';
import { useDates } from '~/lib/dates';
import { relativeTime } from '~/lib/format';
import { useNow } from '~/lib/live';

export function RelativeTime({ value, since, className }: { value: string; since?: string; className?: string }): ReactNode {
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(since ?? opened);
    const { dateTime, timeZone } = useDates();
    return (
        <time dateTime={value} title={dateTime(value)} className={className}>
            {relativeTime(value, now, timeZone)}
        </time>
    );
}
