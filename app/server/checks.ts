import { checkName, checkOutput, checkState } from '../lib/check';
import { parseLabel } from '../lib/cloudflare';
import type { GitHubClient } from './github';
import { readRunCheck } from './queries';

const windowMs = 7 * 24 * 60 * 60 * 1000;
const prefix = 'check:';

type CheckRecord = {
    at: number;
    finished?: number;
    attempt?: number;
    id?: number;
    sent?: string;
    seen?: number;
    refused?: boolean;
    retryAt?: number;
};

type Publisher = {
    storage: DurableObjectStorage;
    github: GitHubClient;
    retries: number;
    retryDelayMs: number;
    within: <T>(call: PromiseLike<T>) => Promise<T>;
};

const key = (repoId: number, runId: number) => `${prefix}${repoId}:${runId}`;

export function finishCheck({ sql, kv }: DurableObjectStorage, repoId: number, runId: number, attempt: number) {
    if (!sql.exec('SELECT 1 FROM jobs WHERE repo_id = ? AND run_id = ? LIMIT 1', repoId, runId).toArray().length) return;
    kv.put(key(repoId, runId), { ...kv.get<CheckRecord>(key(repoId, runId)), at: Date.now(), finished: attempt });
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
    const launched = sql
        .exec<{ repoId: number; repository: string; label: string; latest: number }>(
            `SELECT launches.repo_id AS repoId, repositories.full_name AS repository, launches.label, MAX(launches.launched_at) AS latest
            FROM launches JOIN repositories ON repositories.repo_id = launches.repo_id
            WHERE launches.launched_at >= ? GROUP BY launches.repo_id, launches.label`,
            since
        )
        .toArray();
    const runs = new Map<string, { repoId: number; runId: number; repository: string; latest: number }>();
    for (const { repoId, repository, label, latest } of launched) {
        const runId = Number(parseLabel(label)!.runId);
        const name = key(repoId, runId);
        runs.set(name, { repoId, runId, repository, latest: Math.max(latest, runs.get(name)?.latest ?? 0) });
    }
    for (const [name, { repoId, runId, repository, latest }] of runs) {
        const record = kv.get<CheckRecord>(name);
        if (record?.sent?.startsWith('completed') && latest <= record.seen!) continue;
        if (record?.retryAt && record.retryAt > Date.now()) continue;
        const seen = Date.now();
        const run = readRunCheck(publisher.storage.sql, repoId, runId, publisher.retries);
        if (!run) continue;
        const sameAttempt = record?.attempt === run.attempt;
        if (sameAttempt && record.refused) continue;
        const url = `${origin}/runs/${repoId}/${runId}`;
        const source = { ...run, finished: record?.finished === run.attempt, now: new Date().toISOString(), url };
        const state = checkState(source);
        const sending = `${state.status}:${state.conclusion ?? ''}`;
        if (sameAttempt && record.sent === sending) continue;
        const reopened = record?.sent?.startsWith('completed') && state.status !== 'completed';
        const [owner, repo] = repository.split('/');
        const save = (patch: Partial<CheckRecord>) =>
            kv.put(name, { ...kv.get<CheckRecord>(name), retryAt: undefined, refused: undefined, attempt: run.attempt, at: Date.now(), ...patch });
        await publisher
            .within(
                publisher.github.publishCheck({
                    owner,
                    repo,
                    checkRunId: sameAttempt && !reopened ? record.id : undefined,
                    headSha: run.headSha,
                    name: checkName(run.jobs[0]),
                    details_url: url,
                    external_id: `${repoId}:${runId}`,
                    ...state,
                    output: checkOutput(source, state),
                })
            )
            .then(
                (id) => {
                    if (id !== undefined) {
                        kv.delete('checks_refused');
                        return save({ id, sent: sending, seen });
                    }
                    if (!kv.get('checks_refused')) console.warn('Check runs skipped: the installation has not granted Checks write access');
                    kv.put('checks_refused', true);
                    save({ refused: true });
                },
                (error) => {
                    console.error(`Check for run ${runId} was not published`, error);
                    kv.put(name, { ...kv.get<CheckRecord>(name), at: record?.at ?? Date.now(), retryAt: Date.now() + publisher.retryDelayMs });
                }
            );
    }
}
