import { useEffect, useState, type ReactNode } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useLocation } from '@tanstack/react-router';
import { PageSection } from '~/components/app/page-section';
import { SectionCard } from '~/components/app/section-card';
import { SettingsHeader } from '~/components/app/settings-header';
import { Shell } from '~/components/app/shell';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { Button } from '~/components/ui/button';
import { limitsIntro } from '~/lib/limits';
import { adminOnly } from '~/lib/member';
import { limitsQuery } from '~/lib/snapshot';

export const Route = createFileRoute('/_owner/settings/limits')({
    beforeLoad: adminOnly,
    loader: async ({ context }) => {
        await context.queryClient.ensureQueryData(limitsQuery());
    },
    component: LimitsSettingsPage,
});

function LimitsSettingsPage(): ReactNode {
    const { data: limits } = useSuspenseQuery(limitsQuery());
    const [saved, setSaved] = useState(false);
    const hash = useLocation({ select: (location) => location.hash });
    useEffect(() => document.getElementById(hash)?.focus(), [hash]);
    return (
        <Shell>
            <PageSection heading={<SettingsHeader />}>
                <SectionCard title="Runner limits">
                    <p className="text-muted-foreground text-sm">{limitsIntro}</p>
                    <LimitsForm key={Object.values(limits).join('-')} limits={limits} onSaved={() => setSaved(true)}>
                        <p role="status" className="text-success me-auto self-center text-sm">
                            {saved && 'Limits saved.'}
                        </p>
                        <Button type="submit" className="min-h-11" onClick={() => setSaved(false)}>
                            Save limits
                        </Button>
                    </LimitsForm>
                </SectionCard>
            </PageSection>
        </Shell>
    );
}
