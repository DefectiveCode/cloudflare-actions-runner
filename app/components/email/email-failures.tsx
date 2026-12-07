import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RelativeTime } from '~/components/app/relative-time';
import { SectionCard } from '~/components/app/section-card';
import { reportNames, type SendFailure } from '~/lib/email';
import { emailFailuresQuery } from '~/lib/email-actions';
import { quantity } from '~/lib/format';

const states: Record<SendFailure['state'], (send: SendFailure) => string> = {
    failed: ({ attempts }) => `Failed after ${quantity(attempts, 'attempt')}`,
    unknown: () => 'No answer from the email service, so it is not sent again',
    unprepared: () => 'The report could not be prepared, so nothing was handed to the email service',
};

export function EmailFailures(): ReactNode {
    const { data } = useQuery(emailFailuresQuery());
    if (!data?.length) return null;
    return (
        <SectionCard title="Email problems">
            <p className="text-muted-foreground text-sm">Emails from the last 14 days that may not have gone out.</p>
            <ul aria-label="Email problems" className="divide-y rounded-lg border">
                {data.map((send) => (
                    <li key={`${send.type} ${send.period} ${send.name}`} className="space-y-1 px-3 py-2.5 text-sm">
                        <p className="font-medium wrap-anywhere">
                            {reportNames[send.type]} for {send.name} · {send.period}
                        </p>
                        <p className="text-muted-foreground text-xs wrap-anywhere">
                            {states[send.state](send)}
                            {' · '}
                            <RelativeTime value={send.at} />
                            {send.error && ` · ${send.error}`}
                        </p>
                    </li>
                ))}
            </ul>
        </SectionCard>
    );
}
