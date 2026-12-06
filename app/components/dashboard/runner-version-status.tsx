import type { ReactNode } from 'react';
import { Help } from '~/components/dashboard/job-field';
import { useDates, type Dates } from '~/lib/dates';
import { runnerPolicyUrl, staleAfterDays, supportDays, type RunnerSupport } from '~/lib/runner-version';

export const supportStates = {
    current: { label: 'Up to date', icon: 'check', tone: 'text-success' },
    behind: { label: 'Update available', icon: 'triangle-exclamation', tone: 'text-warning' },
    unsupported: { label: 'No longer supported', icon: 'xmark', tone: 'text-destructive' },
};

export function supportText({ state, latest, deadline }: RunnerSupport, { shortDate }: Dates) {
    if (!deadline) return 'This is the latest actions/runner release.';
    const date = shortDate(deadline);
    const rule = `GitHub stops assigning jobs to a self-hosted runner ${supportDays} days after a newer release`;
    if (state === 'unsupported') return `${rule}. For this version that was about ${date}. Deploy runner ${latest}.`;
    if (state === 'behind') return `Runner ${latest} is more than ${staleAfterDays} days newer. ${rule}: about ${date} for this version.`;
    return `Runner ${latest} is out, less than ${staleAfterDays} days newer. ${rule}: about ${date} for this version.`;
}

export function RunnerVersionStatus({ support }: { support: RunnerSupport }): ReactNode {
    const { label, icon, tone } = supportStates[support.state];
    const dates = useDates();
    return (
        <Help field={`runner version: ${label}`} icon={icon} className={tone}>
            <strong className="block">{label}</strong>
            {supportText(support, dates)}{' '}
            <a href={runnerPolicyUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                GitHub’s update rule
            </a>
        </Help>
    );
}
