import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { SettingsHeader } from '~/components/app/settings-header';
import { Shell } from '~/components/app/shell';
import { GitHubAppSettings } from '~/components/dashboard/github-app-settings';
import { EmailSetup } from '~/components/email/email-setup';
import { adminOnly } from '~/lib/member';

export const Route = createFileRoute('/_owner/settings/installation')({ beforeLoad: adminOnly, component: InstallationSettingsPage });

function InstallationSettingsPage(): ReactNode {
    return (
        <Shell>
            <SettingsHeader />
            <GitHubAppSettings />
            <EmailSetup />
        </Shell>
    );
}
