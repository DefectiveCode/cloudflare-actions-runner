import type { Report } from '../../server/report';
import { longBranch, longRepository, longTitle, unbroken } from './names';

const week = 7 * 86_400_000;

export const reportTotals = {
    run: 4,
    succeeded: 3,
    failed: 1,
    failedAttempts: 1,
    canceled: 0,
    problems: 0,
    cost: 1,
    successRate: 0.75,
    reruns: 0,
    recovered: 0,
};

export const reportJob = { repoId: 1, runId: 2, repository: 'acme/widgets', workflow: 'CI', job: 'test', ref: 'main' };

export const smallReport: Report = {
    current: reportTotals,
    previous: reportTotals,
    empty: false,
    failures: [{ ...reportJob, count: 1 }],
    problems: [{ label: 'Runner lost', count: 1 }],
    slowest: [{ repository: 'acme/widgets', workflow: 'CI', seconds: 60, runs: 1, previousSeconds: null }],
    recovered: [reportJob],
};

const longRef = { ...reportJob, repository: longRepository, workflow: longTitle, job: unbroken, ref: longBranch };

export const hugeReport: Report = {
    current: { ...reportTotals, run: 1_284_332, succeeded: 1_000_000, failed: 284_332, problems: 12_000, cost: 98_765.4321, successRate: 0.7786 },
    previous: { ...reportTotals, run: 0, succeeded: 0, failed: 0, cost: 0, successRate: null },
    empty: false,
    failures: Array.from({ length: 5 }, () => ({ ...longRef, count: 99_999 })),
    problems: ['Runner lost', 'Hit time limit', 'Never claimed'].map((label) => ({ label, count: 4000 })),
    slowest: Array.from({ length: 5 }, () => ({
        repository: longRepository,
        workflow: longTitle,
        seconds: 359_999,
        runs: 100_000,
        previousSeconds: 12,
    })),
    recovered: [longRef],
};

export async function playgroundEmails(origin: string) {
    const { renderLinkPage, renderReport, renderTest, renderUpgrade, renderVerification } = await import('../../server/email-templates');
    const url = `${origin}/email/verify?token=t`;
    const unsubscribeUrl = `${origin}/email/unsubscribe?token=t`;
    const report = (type: 'weekly' | 'daily', data: Report, organization = 'acme') =>
        renderReport({
            origin,
            unsubscribeUrl,
            type,
            window: { previous: 0, from: week, to: type === 'weekly' ? 2 * week : week + 86_400_000 },
            timeZone: 'UTC',
            organization,
            report: data,
        });
    const link = { address: 'a@example.com', type: 'weekly' as const };
    const page = async (title: string, render: Promise<string>) => ({ title, subject: 'Link page', html: await render });
    const mail = async (title: string, render: Promise<{ subject: string; html: string }>) => ({ title, ...(await render) });
    return Promise.all([
        mail('Test', renderTest({ origin, url })),
        mail('Test, address already confirmed', renderTest({ origin })),
        mail('Verification', renderVerification({ origin, url })),
        mail('Weekly report', report('weekly', smallReport)),
        mail('Weekly report, long names and huge numbers', report('weekly', hugeReport, unbroken.slice(0, 39))),
        mail('Daily report', report('daily', smallReport)),
        mail('Upgrade notice', renderUpgrade({ origin, release: { version: '2.0.0', url: origin }, unsubscribeUrl })),
        page('Link page: confirm', renderLinkPage({ origin, purpose: 'verify', done: false, link })),
        page('Link page: unsubscribe', renderLinkPage({ origin, purpose: 'unsubscribe', done: false, link })),
        page('Link page: confirmed', renderLinkPage({ origin, purpose: 'verify', done: true, link: null })),
        page('Link page: expired', renderLinkPage({ origin, purpose: 'verify', done: false, link: null })),
    ]);
}
