import type { ReactNode } from 'react';
import { Help } from '~/components/dashboard/job-field';
import { Badge } from '~/components/ui/badge';
import { Card } from '~/components/ui/card';
import { ago, quantity } from '~/lib/jobs';
import { useNow } from '~/lib/live';
import { cn } from '~/lib/utils';
import type { Health, Installation } from '~/lib/activity';

const statuses = {
    needs_setup: {
        label: 'Needs setup',
        tone: 'bg-warning-surface text-warning',
        help: 'The GitHub App is not installed yet, so no jobs can reach this installation.',
    },
    connected: {
        label: 'Connected — run a test',
        tone: 'bg-secondary text-secondary-foreground',
        help: 'The GitHub App is installed. No job has run on this installation yet.',
    },
    verified: {
        label: 'Verified',
        tone: 'bg-success-surface text-success',
        help: 'GitHub events are arriving and a runner has completed a job.',
    },
};

export function HealthStrip({ health, installation, snapshotAt }: { health: Health; installation: Installation; snapshotAt: string }): ReactNode {
    const status = statuses[health.status];
    const now = useNow(snapshotAt);
    const facts = [
        [
            'Last GitHub event',
            health.lastEventAt ? ago(health.lastEventAt, now) : 'No jobs yet',
            'When GitHub last delivered a webhook to this installation.',
        ],
        [
            'GitHub App access',
            quantity(installation.repositories.length, 'repository', 'repositories'),
            `Repositories the GitHub App can run jobs for: ${installation.repositories.join(', ') || 'none yet'}.`,
        ],
        ['Runner version', installation.runnerVersion, 'The GitHub Actions runner version built into new containers.'],
    ];
    return (
        <Card role="region" aria-label="Installation health" className="flex-row flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-1">
                <Badge variant="secondary" className={cn('rounded-full px-2.5 py-1', status.tone)}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {status.label}
                </Badge>
                <Help field="installation status">{status.help}</Help>
            </div>
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                {facts.map(([label, value, help]) => (
                    <div key={label} className="flex items-center gap-1.5">
                        <dt className="text-muted-foreground flex items-center gap-0.5 text-xs">
                            {label}
                            <Help field={label}>{help}</Help>
                        </dt>
                        <dd className="font-medium">{value}</dd>
                    </div>
                ))}
            </dl>
        </Card>
    );
}
