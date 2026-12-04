import type { Octokit } from '@octokit/core';
import { composePaginateRest } from '@octokit/plugin-paginate-rest';
import { RequestError } from '@octokit/request-error';
import { escapeRegExp, groupBy, mapValues } from 'es-toolkit';
import type { PullRequest } from '../lib/activity';
import type { Estimate } from '../lib/estimate';
import { buildGraph, withStarting, type GraphJob, type NodeDefinition, type NodeKind, type RunGraph } from '../lib/graph';

export type RunSource = {
    repository: string;
    runId: number;
    since: number;
    pullRequest: PullRequest | undefined;
    starting: number[];
    estimates: Record<number, Estimate>;
};

type Definition = { id: string; name: string | { expression: string }; needs: string[]; kind: NodeKind };

const unknownContexts = ['matrix', 'needs', 'inputs', 'vars', 'strategy'];
const unknownValue = '\u0000';

const sharedMs = 3_000;

const parsed = new Map<string, Definition[]>();
const recent = new Map<string, { at: number; response: ReturnType<typeof fetchRun> }>();

function latestForName<T extends { name: string; run_attempt?: number }>(jobs: T[]) {
    const newest = mapValues(
        groupBy(jobs, (job) => job.name),
        (attempts) => Math.max(...attempts.map((job) => job.run_attempt ?? 1))
    );
    return jobs.filter((job) => (job.run_attempt ?? 1) === newest[job.name]);
}

async function fetchRun(client: Octokit, owner: string, repo: string, runId: number) {
    const target = { owner, repo, run_id: runId };
    const [{ data: run }, listed] = await Promise.all([
        client.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}', target),
        composePaginateRest(client, 'GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs', { ...target, filter: 'all', per_page: 100 }),
    ]);
    return { run, listed: latestForName(listed) };
}

function sharedRun(client: Octokit, owner: string, repo: string, runId: number, since: number) {
    const key = `${owner}/${repo}/${runId}/${since}`;
    const now = Date.now();
    for (const [stale, { at }] of recent) if (now - at >= sharedMs) recent.delete(stale);
    const hit = recent.get(key);
    if (hit) return hit.response;
    const response = fetchRun(client, owner, repo, runId);
    recent.set(key, { at: now, response });
    response.catch(() => recent.delete(key));
    return response;
}

async function parseDefinitions(path: string, content: string): Promise<Definition[]> {
    const { parseWorkflow, convertWorkflowTemplate, NoOperationTraceWriter, isString, isBasicExpression } = await import('@actions/workflow-parser');
    const { context, value } = parseWorkflow({ name: path, content }, new NoOperationTraceWriter());
    const template = value && (await convertWorkflowTemplate(context, value));
    if (!template?.jobs?.length || template.errors?.length) throw new Error(`Workflow ${path} could not be parsed`);
    return template.jobs.map((job) => ({
        id: job.id.value,
        name:
            job.name && isBasicExpression(job.name)
                ? { expression: job.name.expression }
                : job.name && isString(job.name)
                  ? job.name.value
                  : job.id.value,
        needs: job.needs?.map((need) => need.value) ?? [],
        kind: job.type === 'reusableWorkflowJob' ? 'reusable' : job.strategy ? 'matrix' : 'job',
    }));
}

async function named(definitions: Definition[], github: Record<string, string | number>): Promise<NodeDefinition[]> {
    const { Lexer, Parser, Evaluator, data } = await import('@actions/expressions');
    class Unknown extends data.Dictionary {
        get() {
            return new data.StringData(unknownValue);
        }
    }
    const context = new data.Dictionary(
        { key: 'github', value: JSON.parse(JSON.stringify(github), data.reviver) },
        ...unknownContexts.map((key) => ({ key, value: new Unknown() }))
    );
    return definitions.map(({ name, ...definition }) => {
        if (typeof name === 'string') return { ...definition, name };
        const tree = new Parser(new Lexer(name.expression).lex().tokens, ['github', ...unknownContexts], []).parse();
        const parts = new Evaluator(tree, context).evaluate().coerceString().split(unknownValue);
        const pattern = parts.length > 1 && parts.join('') ? parts.map(escapeRegExp).join('.*') : undefined;
        return { ...definition, name: parts.join('…'), pattern };
    });
}

const unavailable = async (client: Octokit, error: Error) => {
    console.error('Job graph unavailable', error.message);
    if (!(error instanceof RequestError) || (error.status !== 403 && error.status !== 404)) {
        return 'The workflow file could not be drawn as a job graph.';
    }
    if (error.status === 403) await client.auth({ type: 'installation', refresh: true });
    return 'GitHub did not return the workflow file. Give the GitHub App read access to Contents to draw the job graph.';
};

export async function readRunGraph(client: Octokit, { repository, runId, since, pullRequest, starting, estimates }: RunSource): Promise<RunGraph> {
    const [owner, repo] = repository.split('/');
    const { run, listed } = await sharedRun(client, owner, repo, runId, since);
    const jobs = listed.map((job): GraphJob => ({
        id: Number(job.id),
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
        startedAt: (job.status === 'in_progress' || job.status === 'completed') && job.conclusion !== 'skipped' ? job.started_at : null,
        completedAt: job.completed_at,
        htmlUrl: job.html_url!,
        runnerName: job.runner_name || null,
        estimate: estimates[Number(job.id)],
        steps: (job.steps ?? []).map((step) => ({
            number: step.number,
            name: step.name,
            status: step.status,
            conclusion: step.conclusion,
            startedAt: step.conclusion === 'skipped' ? null : (step.started_at ?? null),
            completedAt: step.completed_at ?? null,
        })),
    }));
    const path = run.path.replace(/@.*$/, '');
    const branch = run.head_branch ?? '';

    const draw = async () => {
        const key = `${repository}/${path}@${run.head_sha}`;
        let definitions = parsed.get(key);
        if (!definitions) {
            const { data } = await client.request('GET /repos/{owner}/{repo}/contents/{path}', {
                owner,
                repo,
                path,
                ref: run.head_sha,
                mediaType: { format: 'raw' },
            });
            definitions = await parseDefinitions(path, data as unknown as string);
            parsed.set(key, definitions);
        }
        const nodes = await named(definitions, {
            repository,
            repository_owner: owner,
            workflow: run.name ?? '',
            ref_name: branch,
            head_ref: branch,
            sha: run.head_sha,
            event_name: run.event,
            actor: run.actor?.login ?? '',
            run_id: Number(run.id),
            run_number: run.run_number,
            run_attempt: run.run_attempt ?? 1,
        });
        return { ...buildGraph(nodes, jobs, run.status === 'completed'), reason: null };
    };

    const graph = {
        repository,
        pullRequest,
        run: {
            id: Number(run.id),
            attempt: run.run_attempt ?? 1,
            workflow: run.name ?? path,
            title: run.display_title,
            status: run.status!,
            conclusion: run.conclusion,
            branch,
            sha: run.head_sha,
            htmlUrl: run.html_url,
        },
        ...(await draw().catch(async (error: Error) => ({ nodes: [], unplaced: jobs, reason: await unavailable(client, error) }))),
    };
    return withStarting(graph, new Set(starting));
}
