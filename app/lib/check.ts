import { claimedLaunches, isProblem, money, problemReasons, result, totalCost, type Launch } from './activity';
import { companyDomain, productName } from './brand';
import { claimedProblemReasons, profileText } from './cloudflare';
import { duration, quantity, secondsBetween } from './jobs';
import type { Job } from './proof';

export function checkName({ workflowName, workflowPath }: Pick<Job, 'workflowName' | 'workflowPath'>) {
    const workflow = (workflowName || workflowPath).split('@')[0].replace(/^\.github\/workflows\//, '');
    return workflow ? `${productName} / ${workflow}` : productName;
}

const summaryBudget = 60_000;
const footer = `Runs on ${productName} · [${companyDomain}](https://${companyDomain})`;

export type CheckState = { status: 'queued' | 'in_progress' | 'completed'; conclusion?: 'success' | 'failure' };

type CheckSource = Readonly<{
    jobs: readonly Job[];
    launches: readonly Launch[];
    givenUp: ReadonlySet<number>;
    finished: boolean;
    now: string;
    url: string;
}>;

export function checkState({ jobs, launches, givenUp, finished }: CheckSource): CheckState {
    const claimed = claimedLaunches(launches);
    const settled = jobs.every((job) => givenUp.has(job.id) || (job.status === 'completed' && claimed.get(job.id)?.stoppedAt !== null));
    if (settled && (finished || jobs.some((job) => givenUp.has(job.id)))) {
        const failed = jobs.some((job) => givenUp.has(job.id) || result(job, claimed.get(job.id)) === 'Runner problem');
        return { status: 'completed', conclusion: failed ? 'failure' : 'success' };
    }
    return { status: claimed.size ? 'in_progress' : 'queued' };
}

const inline = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|]/g, '\\$&');

const explanations = {
    success: 'Our runners did their part. Whether the workflow passed is reported by GitHub’s own checks.',
    failure: 'A Cloudflare runner problem affected this run. Failures in your own workflow are reported by GitHub’s own checks, not here.',
    pending: 'This check follows our runners only. Whether the workflow passes is reported by GitHub’s own checks.',
};

export function checkOutput({ jobs, launches, givenUp, now, url }: CheckSource, { conclusion }: CheckState) {
    const claimed = claimedLaunches(launches);
    const ran = (job: Job) => (job.startedAt && claimed.has(job.id) ? Math.max(0, secondsBetween(job.startedAt, job.completedAt ?? now)) : null);
    const total = jobs.reduce((sum, job) => sum + (ran(job) ?? 0), 0);
    const spent = totalCost(launches, now);
    const estimate = money(spent);
    const title = [
        `${quantity(jobs.length, 'job')} on Cloudflare`,
        total > 0 && duration(total),
        spent > 0 && (estimate.startsWith('<') ? estimate : `~${estimate}`),
    ]
        .filter(Boolean)
        .join(' · ');
    const rows = jobs.map((job) => {
        const seconds = ran(job);
        const outcome = givenUp.has(job.id) ? 'Runner problem' : result(job, claimed.get(job.id));
        return `| [${inline(job.name)}](${url}?job=${job.id}) | ${profileText(job.profile)} | ${seconds === null ? '–' : duration(seconds)} | ${outcome} |`;
    });
    const names = new Map(jobs.map((job) => [job.id, job.name]));
    const problems = [
        ...jobs.filter((job) => givenUp.has(job.id)).map((job) => `- ${inline(job.name)}: gave up after repeated runner problems`),
        ...launches.filter(isProblem).map((launch) => {
            const name = launch.jobId !== null && names.get(launch.jobId);
            const retried = !claimedProblemReasons.some((reason) => reason === launch.stopReason);
            return `- ${problemReasons[launch.stopReason].label}: ${name ? inline(name) : profileText(launch.profile)} (\`${launch.runnerName}\`${retried ? ', retried automatically' : ''})`;
        }),
    ];
    const head = [explanations[conclusion ?? 'pending'], '', '| Job | Machine | Duration | Outcome |', '| --- | --- | --- | --- |'];
    let summary = head.join('\n');
    const append = (lines: string[], rest: (left: number) => string) => {
        for (const [index, line] of lines.entries()) {
            if (summary.length + line.length > summaryBudget) {
                summary += `\n\n${rest(lines.length - index)}`;
                return;
            }
            summary += `\n${line}`;
        }
    };
    append(rows, (left) => `…and ${quantity(left, 'more job')} on [the run page](${url}).`);
    if (problems.length) {
        summary += '\n\n**Runner problems**\n';
        append(problems, (left) => `…and ${quantity(left, 'more problem')}.`);
    }
    return { title, summary: `${summary}\n\n---\n${footer}` };
}
