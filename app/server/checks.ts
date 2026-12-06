import { groupBy } from 'es-toolkit';
import { checkOutput, checkRunId, checkState, type CheckRun, type CheckState } from '../lib/check';
import { productName } from '../lib/brand';
import { parseLabel } from '../lib/cloudflare';
import type { GitHubClient } from './github';
import { readCommitRunIds, readLaunchedRuns, readRunCheck } from './queries';

const windowMs = 7 * 24 * 60 * 60 * 1000;
const prefix = 'check:';

type CheckRecord = {
    at: number;
    finished?: Record<number, number>;
    id?: number;
    sent?: string;
    seen?: number;
    version?: number;
    applied?: number;
    reopened?: boolean;
    refused?: string;
    retryAt?: number;
};

type Publisher = {
    storage: DurableObjectStorage;
    github: GitHubClient;
    retries: number;
    retryDelayMs: number;
    within: <T>(call: PromiseLike<T>) => Promise<T>;
};

const key = (repoId: number, headSha: string) => `${prefix}${repoId}:${headSha}`;

export function noteCommit({ kv }: DurableObjectStorage, repoId: number, headSha: string, completed?: { runId: number; attempt: number }) {
    const record = kv.get<CheckRecord>(key(repoId, headSha));
    const finished = completed && {
        ...record?.finished,
        [completed.runId]: Math.max(completed.attempt, record?.finished?.[completed.runId] ?? 0),
    };
    kv.put(key(repoId, headSha), { ...record, at: Date.now(), version: (record?.version ?? 0) + 1, finished: finished ?? record?.finished });
}

export function pruneChecks({ kv }: DurableObjectStorage) {
    const expired = [...kv.list<CheckRecord>({ prefix })].filter(([, record]) => record.at < Date.now() - windowMs);
    for (const [name] of expired) kv.delete(name);
}

export async function publishChecks(publisher: Publisher) {
    const { sql, kv } = publisher.storage;
    const origin = kv.get<string>('origin');
    if (!origin || !publisher.github.connected) return;
    const since = Math.max(kv.get<number>('checks_since') ?? 0, Date.now() - windowMs);
    const commits = groupBy(readLaunchedRuns(sql, since), ({ repoId, headSha }) => key(repoId, headSha));
    for (const [name, launched] of Object.entries(commits)) {
        const [{ repoId, headSha, repository }] = launched;
        const record = kv.get<CheckRecord>(name);
        const completed = record?.sent?.startsWith('completed');
        const applied = record?.version;
        if (completed && record!.applied === applied && Math.max(...launched.map(({ latest }) => latest)) <= record!.seen!) continue;
        if (record?.retryAt && record.retryAt > Date.now()) continue;
        const seen = Date.now();
        const runs = readCommitRunIds(sql, repoId, headSha).flatMap((runId): CheckRun[] => {
            const run = readRunCheck(sql, repoId, runId, publisher.retries);
            return run ? [{ ...run, finished: record?.finished?.[runId] === run.attempt }] : [];
        });
        const attempts = runs.map(({ runId, attempt }) => `${runId}.${attempt}`).join();
        if (record?.refused === attempts) continue;
        const url = `${origin}/runs/${repoId}`;
        const source = { runs, now: new Date().toISOString(), url };
        const computed = checkState(source);
        const state: CheckState = completed && computed.status === 'queued' ? { status: 'in_progress' } : computed;
        const reopened = state.status !== 'completed' && (completed || record?.reopened === true);
        const sending = `${state.status}:${state.conclusion ?? ''}:${attempts}`;
        if (record?.sent === sending) {
            kv.put(name, { ...record, seen, applied });
            continue;
        }
        const [owner, repo] = repository.split('/');
        const save = (patch: Partial<CheckRecord>) =>
            kv.put(name, { ...kv.get<CheckRecord>(name), retryAt: undefined, refused: undefined, at: Date.now(), ...patch });
        await publisher
            .within(
                publisher.github.publishCheck({
                    owner,
                    repo,
                    checkRunId: record?.id,
                    headSha,
                    name: productName,
                    details_url: `${url}/${checkRunId(runs)}`,
                    external_id: `${repoId}:${headSha}`,
                    ...state,
                    output: checkOutput(source, state, reopened),
                })
            )
            .then(
                (id) => {
                    if (id !== undefined) {
                        kv.delete('checks_refused');
                        return save({ id, sent: sending, seen, applied, reopened });
                    }
                    if (!kv.get('checks_refused')) console.warn('Check runs skipped: the installation has not granted Checks write access');
                    kv.put('checks_refused', true);
                    save({ refused: attempts });
                },
                (error) => {
                    console.error(`Check for commit ${headSha} was not published`, error);
                    kv.put(name, { ...kv.get<CheckRecord>(name), at: record?.at ?? Date.now(), retryAt: Date.now() + publisher.retryDelayMs });
                }
            );
    }
}
