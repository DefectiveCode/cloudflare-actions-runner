import type { ReactNode } from 'react';
import { Help } from '~/components/dashboard/job-field';
import { useDates } from '~/lib/dates';
import type { Dates } from '~/lib/format';
import { downloadLeadDays, runnerPolicyUrl, staleAfterDays, supportDays, type ReportedDownload, type RunnerSupport } from '~/lib/runner-version';

export const supportStates = {
    current: { label: 'Up to date', icon: 'check', tone: 'text-success' },
    behind: { label: 'Update available', icon: 'triangle-exclamation', tone: 'text-warning' },
    downloading: { label: 'Downloading at start', icon: 'download', tone: 'text-warning' },
    download_failed: { label: 'Download failed', icon: 'xmark', tone: 'text-destructive' },
    unsupported: { label: 'No longer supported', icon: 'xmark', tone: 'text-destructive' },
};

export const versionState = ({ state }: RunnerSupport, reported: ReportedDownload | null) =>
    reported && !reported.downloaded ? 'download_failed' : state;

export function supportText(support: RunnerSupport, reported: ReportedDownload | null, { shortDate }: Dates) {
    const { latest, deadline, download } = support;
    const state = versionState(support, reported);
    if (!deadline) return 'This is the latest actions/runner release.';
    const date = shortDate(deadline);
    const rule = `GitHub stops assigning jobs to a self-hosted runner ${supportDays} days after a newer release`;
    const fallback = `Runners do not update themselves, so from ${downloadLeadDays} days before then each new runner downloads the latest release when it starts.`;
    if (state === 'download_failed') {
        return `The last new runner could not download ${reported!.version} and ran the version built into this installation. ${rule}: about ${date} for that version. Update this installation to build ${latest} in.`;
    }
    if (state === 'downloading') {
        return `${rule}: about ${date} for the version built into this installation. Each new runner downloads ${download} before its job, which slows startup. Update this installation to build it in.`;
    }
    if (state === 'unsupported') return `${rule}. For this version that was about ${date}. Update this installation to get runner ${latest}.`;
    if (state === 'behind') return `Runner ${latest} is more than ${staleAfterDays} days newer. ${rule}: about ${date} for this version. ${fallback}`;
    return `Runner ${latest} is out, less than ${staleAfterDays} days newer. ${rule}: about ${date} for this version.`;
}

export function RunnerVersionStatus({ support, reported }: { support: RunnerSupport; reported: ReportedDownload | null }): ReactNode {
    const { label, icon, tone } = supportStates[versionState(support, reported)];
    const dates = useDates();
    return (
        <Help field={`runner version: ${label}`} icon={icon} className={tone}>
            <strong className="block">{label}</strong>
            {supportText(support, reported, dates)}{' '}
            <a href={runnerPolicyUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                GitHub’s update rule
            </a>
        </Help>
    );
}
