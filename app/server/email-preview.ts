import { emailPaths, type ReportType } from '../lib/email';
import { repositoryUrl } from '../lib/jobs';
import { productRepository } from '../lib/product';
import { renderReport, renderUpgrade } from './email-templates';
import type { Report, Totals } from './report';

const day = 86_400_000;

const totals = (values: Partial<Totals>): Totals => ({
    run: 0,
    succeeded: 0,
    failed: 0,
    failedAttempts: 0,
    canceled: 0,
    problems: 0,
    cost: 0,
    successRate: null,
    reruns: 0,
    recovered: 0,
    ...values,
});

const job = { repoId: 1, runId: 9100, repository: 'acme/widgets', workflow: 'CI' };

const report: Report = {
    current: totals({
        run: 248,
        succeeded: 231,
        failed: 14,
        failedAttempts: 21,
        canceled: 3,
        problems: 2,
        cost: 6.42,
        successRate: 0.943,
        reruns: 9,
        recovered: 5,
    }),
    previous: totals({
        run: 205,
        succeeded: 196,
        failed: 8,
        failedAttempts: 11,
        canceled: 1,
        problems: 0,
        cost: 5.1,
        successRate: 0.961,
        reruns: 4,
        recovered: 2,
    }),
    empty: false,
    failures: [
        { ...job, job: 'test (node 22)', ref: 'Add retries to the upload client', count: 6 },
        { ...job, runId: 9101, repository: 'acme/api', job: 'integration', ref: 'main', count: 4 },
    ],
    problems: [
        { label: 'Never claimed', count: 1 },
        { label: 'Runner lost', count: 1 },
    ],
    slowest: [
        { repository: 'acme/widgets', workflow: 'Release', seconds: 1284, runs: 4, previousSeconds: 1190 },
        { repository: 'acme/api', workflow: 'CI', seconds: 642, runs: 71, previousSeconds: 655 },
        { repository: 'acme/widgets', workflow: 'CI', seconds: 318, runs: 96, previousSeconds: null },
    ],
    recovered: [{ ...job, job: 'test (node 22)', ref: 'Add retries to the upload client' }],
};

export function renderPreview(type: ReportType, origin: string, now = Date.now()) {
    const unsubscribeUrl = `${origin}${emailPaths.unsubscribe}?token=preview`;
    if (type === 'upgrade') {
        const release = { version: '9.9.9', url: `${repositoryUrl(productRepository)}/releases` };
        return renderUpgrade({ origin, release, unsubscribeUrl });
    }
    const to = now - (now % day);
    const length = type === 'weekly' ? 7 * day : day;
    return renderReport({
        origin,
        unsubscribeUrl,
        type,
        window: { previous: to - 2 * length, from: to - length, to },
        timeZone: 'UTC',
        organization: 'acme',
        report,
    });
}
