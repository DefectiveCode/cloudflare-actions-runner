import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { SectionCard } from '~/components/app/section-card';
import { SettingsHeader } from '~/components/app/settings-header';
import { Shell } from '~/components/app/shell';
import { SignOutOthers } from '~/components/app/sign-out-others';
import { TimezonePicker } from '~/components/app/timezone-picker';
import { ReportSettings } from '~/components/email/report-settings';
import { useDates } from '~/lib/dates';
import { useSaveTimezone } from '~/lib/use-timezone';

export const Route = createFileRoute('/_owner/settings/')({ component: SettingsPage });

function SettingsPage(): ReactNode {
    const { timeZone, dateTime } = useDates();
    const save = useSaveTimezone();
    return (
        <Shell>
            <PageSection heading={<SettingsHeader />}>
                <SectionCard title="Time zone">
                    <p className="text-muted-foreground text-sm">
                        Dates, times and daily activity are shown in this time zone, for your account only.
                    </p>
                    <TimezonePicker value={timeZone} disabled={save.isPending} onChange={(timezone) => save.mutate({ timezone, detected: false })} />
                    {save.error && (
                        <p role="alert" className="text-destructive text-sm">
                            {save.error.message}
                        </p>
                    )}
                    <p role="status" suppressHydrationWarning className="text-muted-foreground text-xs tabular-nums">
                        Now: {dateTime(new Date().toISOString())}
                    </p>
                </SectionCard>
                <ReportSettings />
                <SectionCard title="Sessions">
                    <p className="text-muted-foreground text-sm">Every other browser signed in as you has to sign in again.</p>
                    <SignOutOthers />
                </SectionCard>
            </PageSection>
        </Shell>
    );
}
