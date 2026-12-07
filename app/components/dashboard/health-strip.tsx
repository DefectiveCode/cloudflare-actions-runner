import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { RunnerVersionStatus } from '~/components/dashboard/runner-version-status';
import { RelativeTime } from '~/components/app/relative-time';
import { Card } from '~/components/ui/card';
import { cn } from '~/lib/utils';
import type { Health, Installation } from '~/lib/activity';
import { pages } from '~/lib/pages';
import type { Level } from '~/lib/system-health';
import { useIsAdmin } from '~/lib/member';
import { quantity, relativeTime } from '~/lib/format';
import { useDates } from '~/lib/dates';

export const statuses = {
    needs_setup: {
        label: 'Needs setup',
        tone: 'bg-warning-surface text-warning',
        dot: 'text-warning',
        attention: true,
        help: 'The GitHub App is not installed yet, so no jobs can reach this installation.',
    },
    connected: {
        label: 'Connected — run a test',
        tone: 'bg-secondary text-secondary-foreground',
        dot: 'text-muted-foreground',
        attention: false,
        help: 'The GitHub App is installed. No job has run on this installation yet.',
    },
    verified: {
        label: 'Verified',
        tone: 'bg-success-surface text-success',
        dot: 'text-success',
        attention: false,
        help: 'GitHub events are arriving and a runner has completed a job.',
    },
};

export const levels: Record<Level, { label: string; tone: string }> = {
    ok: { label: 'OK', tone: 'bg-success-surface text-success' },
    warning: { label: 'Warning', tone: 'bg-warning-surface text-warning' },
    error: { label: 'Problem', tone: 'bg-danger-surface text-destructive' },
};

type HealthStripProps = { health: Health; installation: Installation; snapshotAt: string };

const opens = 'rounded wrap-anywhere underline-offset-4 hover:underline';

function Opens({ admin, className, label, children }: { admin: boolean; className: string; label?: string; children: ReactNode }): ReactNode {
    return admin ? (
        <Link to={pages.health.to} className={className} aria-label={label}>
            {children}
        </Link>
    ) : (
        <span className={className}>{children}</span>
    );
}

export function HealthStrip({ health, installation, snapshotAt }: HealthStripProps): ReactNode {
    const status = statuses[health.status];
    const admin = useIsAdmin();
    const { timeZone } = useDates();
    const facts = [
        [
            'Last GitHub event',
            health.lastEventAt ? <RelativeTime value={health.lastEventAt} since={snapshotAt} /> : 'No jobs yet',
            health.lastEventAt ? relativeTime(health.lastEventAt, snapshotAt, timeZone) : 'No jobs yet',
        ],
        [
            'GitHub App access',
            quantity(installation.repositories.length, 'repository', 'repositories'),
            quantity(installation.repositories.length, 'repository', 'repositories'),
        ],
        [
            'Runner version',
            installation.runnerVersion,
            installation.runnerVersion,
            installation.runnerSupport && <RunnerVersionStatus support={installation.runnerSupport} reported={installation.runnerDownload} />,
        ],
    ] as const;
    return (
        <Card role="region" aria-label="Installation health" className="flex-row flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-5">
            <dl className="divide-border grid w-full grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:w-auto sm:flex-wrap sm:items-stretch sm:gap-x-0 sm:divide-x">
                <div className="flex flex-col items-start gap-0.5 sm:pe-6">
                    <dt className="text-muted-foreground text-[13px]">Status</dt>
                    <dd className="text-sm font-medium">
                        <Opens
                            admin={admin}
                            className={cn('inline-flex items-center gap-1.5 rounded', status.attention && 'bg-warning-surface text-warning px-1.5')}
                        >
                            <span aria-hidden="true" className={cn('size-1.5 rounded-full bg-current', status.dot)} />
                            {status.label}
                        </Opens>
                    </dd>
                </div>
                {facts.map(([label, value, text, indicator]) => (
                    <div key={label} className="flex min-w-0 flex-col items-start gap-0.5 sm:px-6">
                        <dt className="text-muted-foreground text-[13px]">{label}</dt>
                        <dd className="flex max-w-full items-center gap-1 text-sm font-medium">
                            <Opens admin={admin} className={opens} label={`${label}: ${text}, open system health`}>
                                {value}
                            </Opens>
                            {indicator}
                        </dd>
                    </div>
                ))}
            </dl>
        </Card>
    );
}
