import { countBy, groupBy, minBy } from 'es-toolkit';
import { claimedLaunches, isProblem, problemReasons, result, totalCost, type Launch } from './activity';
import { companyDomain, productName } from './brand';
import { claimedProblemReasons, profileText } from './cloudflare';
import { secondsBetween } from './jobs';
import type { Job } from './proof';
import { duration, money, quantity } from './format';

const summaryBudget = 60_000;
const footer = `Runs on ${productName} · [${companyDomain}](https://${companyDomain})`;

export type CheckState = { status: 'queued' | 'in_progress' | 'completed'; conclusion?: 'success' | 'failure' };

export type CheckRun = Readonly<{
    runId: number;
    attempt: number;
    event: string;
    jobs: readonly Job[];
    launches: readonly Launch[];
    givenUp: ReadonlySet<number>;
    finished: boolean;
}>;

type CheckSource = Readonly<{ runs: readonly CheckRun[]; now: string; url: string }>;

function settled({ jobs, launches, givenUp, finished }: CheckRun) {
    const claimed = claimedLaunches(launches);
    const idle = jobs.every((job) => givenUp.has(job.id) || (job.status === 'completed' && claimed.get(job.id)?.stoppedAt !== null));
    return idle && (finished || jobs.some((job) => givenUp.has(job.id)));
}

function outcomes({ jobs, launches, givenUp }: CheckRun) {
    const claimed = claimedLaunches(launches);
    return jobs.map((job) => (givenUp.has(job.id) ? 'Runner problem' : result(job, claimed.get(job.id))));
}

export function checkState({ runs }: Pick<CheckSource, 'runs'>): CheckState {
    if (runs.every(settled)) {
        const failed = runs.some((run) => outcomes(run).includes('Runner problem'));
        return { status: 'completed', conclusion: failed ? 'failure' : 'success' };
    }
    return { status: runs.some(({ launches }) => claimedLaunches(launches).size) ? 'in_progress' : 'queued' };
}

const urgency = ['Runner problem', 'Job failed', 'Running', 'Queued'] as const;

const rank = (run: CheckRun) => {
    const found = outcomes(run);
    const index = urgency.findIndex((outcome) => found.includes(outcome));
    return index === -1 ? urgency.length : index;
};

export const checkRunId = (runs: readonly CheckRun[]) => minBy(runs, rank)!.runId;

const inline = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|]/g, '\\$&');

const workflowLabel = ({ runId, jobs: [{ workflowName, workflowPath }] }: CheckRun) =>
    (workflowName || workflowPath).split('@')[0].replace(/^\.github\/workflows\//, '') || `Run ${runId}`;

const explanations = {
    success: 'Our runners did their part. Whether the workflows passed is reported by GitHub’s own checks.',
    failure: 'A Cloudflare runner problem affected this commit. Failures in your own workflows are reported by GitHub’s own checks, not here.',
    pending: 'This check follows our runners only. Whether the workflows pass is reported by GitHub’s own checks.',
};

const counted: Partial<Record<ReturnType<typeof outcomes>[number], string>> = {
    'Job failed': 'failed',
    'Runner problem': 'lost to a runner problem',
};

function headline(runs: readonly CheckRun[], { status }: CheckState, again: boolean) {
    if (again) return 'Running again on Cloudflare';
    if (status === 'queued') return 'Waiting for a runner';
    if (status === 'in_progress') return 'Running on Cloudflare';
    const totals = Object.entries(countBy(runs.flatMap(outcomes), (outcome) => counted[outcome] ?? outcome.toLowerCase()));
    return `Finished: ${totals.map(([outcome, total]) => `${total} ${outcome}`).join(', ')}`;
}

export function checkOutput({ runs, now, url }: CheckSource, { status, conclusion }: CheckState, again = false) {
    const jobs = runs.flatMap((run) => run.jobs);
    const launches = runs.flatMap((run) => run.launches);
    const claimed = claimedLaunches(launches);
    const ran = (job: Job) => (job.startedAt && claimed.has(job.id) ? Math.max(0, secondsBetween(job.startedAt, job.completedAt ?? now)) : null);
    const total = jobs.reduce((sum, job) => sum + (ran(job) ?? 0), 0);
    const spent = totalCost(launches, now);
    const estimate = money(spent);
    const title = [
        again && 'Running again',
        `${quantity(jobs.length, 'job')} on Cloudflare`,
        total > 0 && duration(total),
        spent > 0 && (estimate.startsWith('<') ? estimate : `~${estimate}`),
    ]
        .filter(Boolean)
        .join(' · ');
    const events = new Set(runs.map((run) => run.event).filter(Boolean));
    const heading = (run: CheckRun) => `${inline(workflowLabel(run))}${events.size > 1 && run.event ? ` (${inline(run.event)})` : ''}`;
    const groups = Object.values(groupBy(runs, heading));
    const page = `${url}/${checkRunId(runs)}`;
    let summary = `## ${headline(runs, { status, conclusion }, again)}\n\n**[Open in ${productName} →](${page})**\n\n${explanations[conclusion ?? 'pending']}`;
    const append = <T>(items: readonly T[], line: (item: T) => string, rest: (left: number) => string) => {
        for (const [index, item] of items.entries()) {
            const next = line(item);
            if (summary.length + next.length > summaryBudget) {
                summary += `\n\n${rest(items.length - index)}`;
                return;
            }
            summary += `\n${next}`;
        }
    };
    const rows = groups.flatMap((group) =>
        group.flatMap((run) => {
            const found = outcomes(run);
            return run.jobs.map((job, index) => ({ run, job, outcome: found[index], first: run === group[0] && index === 0 }));
        })
    );
    append(
        rows,
        ({ run, job, outcome, first }) => {
            const seconds = ran(job);
            const table = first ? `\n### ${heading(run)}\n\n| Job | Machine | Duration | Outcome |\n| --- | --- | --- | --- |\n` : '';
            return `${table}| [${inline(job.name)}](${url}/${run.runId}?job=${job.id}) | ${profileText(job.profile)} | ${seconds === null ? '–' : duration(seconds)} | ${outcome} |`;
        },
        (left) => `…and ${quantity(left, 'more job')} on [the run page](${url}/${checkRunId(runs)}).`
    );
    const problems = runs.flatMap((run) => {
        const names = new Map(run.jobs.map((job) => [job.id, job.name]));
        const where = (subject: string) => `${heading(run)} / ${subject}`;
        return [
            ...run.jobs.filter((job) => run.givenUp.has(job.id)).map((job) => `- ${where(inline(job.name))}: gave up after repeated runner problems`),
            ...run.launches.filter(isProblem).map((launch) => {
                const name = launch.jobId !== null && names.get(launch.jobId);
                const retried = !claimedProblemReasons.some((reason) => reason === launch.stopReason);
                return `- ${problemReasons[launch.stopReason].label}: ${where(name ? inline(name) : profileText(launch.profile))} (\`${launch.runnerName}\`${retried ? ', retried automatically' : ''})`;
            }),
        ];
    });
    if (problems.length) {
        summary += '\n\n**Runner problems**\n';
        append(
            problems,
            (line) => line,
            (left) => `…and ${quantity(left, 'more problem')}.`
        );
    }
    return { title, summary: `${summary}\n\n---\n${footer}` };
}
