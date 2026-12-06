import { useState, type ReactNode } from 'react';
import { useHydrated } from '@tanstack/react-router';
import { useDates } from '~/lib/dates';
import { relativeTime } from '~/lib/format';
import { useNow } from '~/lib/now';

export function RelativeTime({ value, since, className }: { value: string; since?: string; className?: string }): ReactNode {
    const hydrated = useHydrated();
    const [opened] = useState(() => new Date().toISOString());
    const now = useNow(since ?? opened);
    const { dateTime, timeZone } = useDates();
    return (
        <time dateTime={value} title={dateTime(value)} className={className}>
            {since || hydrated ? relativeTime(value, now, timeZone) : dateTime(value)}
        </time>
    );
}
