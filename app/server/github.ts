import { App } from '@octokit/app';
import { Octokit } from '@octokit/core';
import { composePaginateRest } from '@octokit/plugin-paginate-rest';
import { RequestError } from '@octokit/request-error';
import { limitAsync, memoize, shuffle } from 'es-toolkit';
import { createPrivateKey } from 'node:crypto';
import valid from 'semver/functions/valid';
import { runnerVersion } from '../lib/cloudflare';
import { compareAccess, type AppGrants, type InstalledAccess } from '../lib/github-app';
import { productRepository, type ProductRelease } from '../lib/product';
import type { RunnerRelease } from '../lib/runner-version';
import type { QueuedJobs, Repository, WorkflowJob, WorkflowRun } from './coordinator';

export type RepositoryName = { owner: string; repo: string };

export type JitRequest = RepositoryName & { name: string; labels: string[] };

export type Deletion = 'deleted' | 'absent';

export type Membership = 'member' | 'not_member' | 'unknown';

export type CheckRequest = RepositoryName & {
    checkRunId: number | undefined;
    headSha: string;
    name: string;
    details_url: string;
    external_id: string;
    status: 'queued' | 'in_progress' | 'completed';
    conclusion?: 'success' | 'failure';
    output: { title: string; summary: string };
};

export type GitHubUser = { githubId: string; login: string; image: string };

export type Delivery = { id: number; guid: string; delivered_at: string; redelivery: boolean; status_code: number; event: string };

export type DeliveryPage = { deliveries: Delivery[]; next?: string };

export interface GitHubClient {
    webhookDeliveries(since: number, cursor?: string): Promise<DeliveryPage>;
    redeliver(deliveryId: number): Promise<void>;
    findUser(login: string): Promise<GitHubUser | null>;
    publishCheck(request: CheckRequest): Promise<number | undefined>;
    readonly connected: boolean;
    jitConfig(request: JitRequest): Promise<{ runnerId: number; encodedJitConfig: string }>;
    deleteRunner(request: RepositoryName & { runnerId: number }): Promise<Deletion>;
    queuedJobs(): Promise<QueuedJobs[]>;
    uninstall(): Promise<Deletion>;
    access(): Promise<InstalledAccess>;
    organizationMembership(organization: string, login: string): Promise<Membership>;
    githubLogin(accountId: string): Promise<string | null>;
    runnerReleases(): Promise<RunnerRelease[]>;
    productRelease(): Promise<ProductRelease | null>;
}

type Credentials = { appId: number; privateKey: string; installationId: number };

const defaultRunnerGroupId = 1;
const repositoriesAtOnce = 5;
const activeRunStatuses = ['queued', 'in_progress'] as const;
const per_page = 100;
const requestTimeoutMs = 10 * 1000;
const backfillTimeoutMs = 25 * 1000;
const backfillRequests = 50;
const releasePages = 10;
const deliveryPages = 20;

const timedFetch = (input: string, init: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.any([AbortSignal.timeout(requestTimeoutMs), ...(init.signal ? [init.signal] : [])]) });

const TimedOctokit = Octokit.defaults({ request: { fetch: timedFetch } });

const refuse = async (): Promise<never> => {
    throw new Error('GitHub App not connected');
};

export const disconnected: GitHubClient = {
    connected: false,
    jitConfig: refuse,
    deleteRunner: refuse,
    queuedJobs: refuse,
    uninstall: refuse,
    access: refuse,
    organizationMembership: refuse,
    githubLogin: refuse,
    publishCheck: refuse,
    webhookDeliveries: refuse,
    redeliver: refuse,
    findUser: (login) => findUser(login),
    runnerReleases: () => runnerReleases(),
    productRelease: () => productRelease(),
};

const secondaryLimitDelayMs = 60 * 1000;

const headerSeconds = (value: string | number | undefined) => (/^\d+$/.test(String(value)) ? Number(value) : 0);

export function rateLimitDelay(error: unknown) {
    if (!(error instanceof RequestError) || (error.status !== 403 && error.status !== 429)) return;
    const headers = error.response?.headers ?? {};
    const exhausted = headers['x-ratelimit-remaining'] === '0';
    const limited = error.status === 429 || headers['retry-after'] !== undefined || exhausted || /secondary rate limit/i.test(error.message);
    if (!limited) return;
    const retryAfter = headerSeconds(headers['retry-after']) * 1000;
    if (retryAfter > 0) return retryAfter;
    const untilReset = exhausted ? headerSeconds(headers['x-ratelimit-reset']) * 1000 - Date.now() : 0;
    return untilReset > 0 ? untilReset : secondaryLimitDelayMs;
}

const deletion = (request: Promise<unknown>) =>
    request.then(
        (): Deletion => 'deleted',
        (error): Deletion => {
            if (error instanceof RequestError && error.status === 404) return 'absent';
            throw error;
        }
    );

export async function convertManifest(code: string) {
    const { data } = await new TimedOctokit().request('POST /app-manifests/{code}/conversions', { code });
    return {
        appId: data.id,
        slug: data.slug!,
        owner: (data.owner as { login: string }).login,
        personal: (data.owner as { type?: string }).type === 'User',
        clientId: data.client_id!,
        clientSecret: data.client_secret!,
        privateKey: createPrivateKey(data.pem).export({ type: 'pkcs8', format: 'pem' }) as string,
        webhookSecret: data.webhook_secret!,
    };
}

async function findUser(login: string, client: Octokit = new TimedOctokit()): Promise<GitHubUser | null> {
    return client.request('GET /users/{username}', { username: login }).then(
        ({ data }) => (data.type === 'User' ? { githubId: String(data.id), login: data.login, image: data.avatar_url } : null),
        (error) => {
            if (error instanceof RequestError && error.status === 404) return null;
            throw error;
        }
    );
}

async function runnerReleases(client: Octokit = new TimedOctokit()): Promise<RunnerRelease[]> {
    const found = [];
    for (let page = 1; page <= releasePages; page++) {
        const { data } = await client.request('GET /repos/{owner}/{repo}/releases', { owner: 'actions', repo: 'runner', per_page, page });
        found.push(...data);
        if (data.length < per_page || data.some((release) => release.tag_name === `v${runnerVersion}`)) break;
    }
    return found
        .filter((release) => !release.draft && !release.prerelease)
        .map((release) => {
            const version = release.tag_name.replace(/^v/, '');
            const archive = release.assets.find(({ name }) => name === `actions-runner-linux-x64-${version}.tar.gz`);
            return { version, publishedAt: release.published_at!, sha256: archive?.digest?.replace(/^sha256:/, '') ?? null };
        });
}

async function productRelease(): Promise<ProductRelease | null> {
    const [owner, repo] = productRepository.split('/');
    return new TimedOctokit().request('GET /repos/{owner}/{repo}/releases/latest', { owner, repo }).then(
        ({ data }) => {
            const version = valid(data.tag_name);
            return version === null ? null : { version, url: data.html_url };
        },
        (error) => {
            if (error instanceof RequestError && error.status === 404) return null;
            throw error;
        }
    );
}

export async function readSignedInUser(accessToken: string) {
    const client = new TimedOctokit({ auth: accessToken });
    const { data: profile } = await client.request('GET /user');
    return profile;
}

const appAuthenticated = memoize(
    ({ appId, privateKey }: Pick<Credentials, 'appId' | 'privateKey'>) => new App({ appId, privateKey, Octokit: TimedOctokit }),
    { getCacheKey: ({ appId, privateKey }) => `${appId} ${privateKey}` }
);

export function isAppDeleted({ appId, privateKey }: Pick<Credentials, 'appId' | 'privateKey'>) {
    return appAuthenticated({ appId, privateKey })
        .octokit.request('GET /app')
        .then(
            () => false,
            (error) => {
                if (error instanceof RequestError && (error.status === 401 || error.status === 404)) return true;
                throw error;
            }
        );
}

export function connectGitHub({ appId, privateKey, installationId }: Credentials) {
    const app = appAuthenticated({ appId, privateKey });
    const octokit = () => app.getInstallationOctokit(installationId);

    const repositories = async () => {
        const found: Repository[] = [];
        for await (const { repository } of app.eachRepository.iterator({ installationId })) {
            found.push({ id: Number(repository.id), full_name: repository.full_name });
        }
        return found;
    };

    const queuedJobs = async () => {
        const request = { signal: AbortSignal.timeout(backfillTimeoutMs) };
        let remaining = backfillRequests;
        const spend = () => remaining > 0 && remaining-- > 0;

        const queuedIn = async (repository: Repository): Promise<QueuedJobs> => {
            const client = await octokit();
            const [owner, repo] = repository.full_name.split('/');
            const jobs: WorkflowJob[] = [];
            const runs: WorkflowRun[] = [];
            for (const status of activeRunStatuses) {
                if (!spend()) break;
                const { data } = await client.request('GET /repos/{owner}/{repo}/actions/runs', { owner, repo, status, per_page, request });
                for (const found of data.workflow_runs) {
                    if (!spend()) break;
                    const run = await client.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs', {
                        owner,
                        repo,
                        run_id: Number(found.id),
                        per_page,
                        request,
                    });
                    const queued = run.data.jobs.filter((job) => job.status === 'queued') as unknown as WorkflowJob[];
                    if (queued.length) runs.push({ ...found, pull_requests: found.pull_requests ?? [] } as unknown as WorkflowRun);
                    jobs.push(...queued);
                }
            }
            return { repository, runs, jobs };
        };

        const settled = await Promise.allSettled(shuffle(await repositories()).map(limitAsync(queuedIn, repositoriesAtOnce)));
        return settled.flatMap((result) => {
            if (result.status === 'fulfilled') return [result.value];
            console.error(result.reason);
            return [];
        });
    };

    return {
        connected: true,
        octokit,
        repositories,
        async jitConfig({ owner, repo, name, labels }: JitRequest) {
            const { data } = await (
                await octokit()
            ).request('POST /repos/{owner}/{repo}/actions/runners/generate-jitconfig', {
                owner,
                repo,
                name,
                labels,
                runner_group_id: defaultRunnerGroupId,
            });
            return { runnerId: data.runner.id, encodedJitConfig: data.encoded_jit_config };
        },
        async deleteRunner({ owner, repo, runnerId }: RepositoryName & { runnerId: number }): Promise<Deletion> {
            const client = await octokit();
            return deletion(client.request('DELETE /repos/{owner}/{repo}/actions/runners/{runner_id}', { owner, repo, runner_id: runnerId }));
        },
        findUser: async (login: string) => findUser(login, await octokit()),
        runnerReleases: async () => runnerReleases(await octokit()),
        productRelease: () => productRelease(),
        uninstall: () => deletion(app.octokit.request('DELETE /app/installations/{installation_id}', { installation_id: installationId })),
        queuedJobs,
        async webhookDeliveries(since: number, cursor?: string): Promise<DeliveryPage> {
            const deliveries: Delivery[] = [];
            let pages = 0;
            const from = { per_page, ...(cursor && { cursor }) };
            for await (const { data, headers } of composePaginateRest.iterator(app.octokit, 'GET /app/hook/deliveries', from)) {
                deliveries.push(...(data as Delivery[]));
                if (data.some(({ delivered_at }) => Date.parse(delivered_at) < since)) break;
                const next = headers.link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
                if (++pages === deliveryPages && next) return { deliveries, next: new URL(next).searchParams.get('cursor')! };
            }
            return { deliveries };
        },
        async redeliver(deliveryId: number) {
            await app.octokit.request('POST /app/hook/deliveries/{delivery_id}/attempts', { delivery_id: deliveryId });
        },
        async publishCheck({ owner, repo, checkRunId, headSha, ...fields }: CheckRequest) {
            const client = await octokit();
            const create = async () => {
                const { data } = await client.request('POST /repos/{owner}/{repo}/check-runs', { owner, repo, head_sha: headSha, ...fields });
                return Number(data.id);
            };
            const invalid = (otherwise: (error: RequestError) => Promise<number>) => (error: unknown) => {
                if (error instanceof RequestError && error.status === 422) return otherwise(error);
                throw error;
            };
            const update = (check_run_id: number) => {
                const patch = async (changes: Partial<typeof fields>) => {
                    await client.request('PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}', { owner, repo, check_run_id, ...changes });
                    return check_run_id;
                };
                const rejected = async (error: RequestError) => {
                    console.error(`GitHub rejected the update to check ${check_run_id}`, error.message);
                    return check_run_id;
                };
                const { status, ...unchanged } = fields;
                return patch(fields)
                    .catch(invalid((error) => (status === 'completed' ? rejected(error) : patch(unchanged))))
                    .catch(invalid(rejected));
            };
            return (checkRunId === undefined ? create() : update(checkRunId)).catch((error) => {
                if (error instanceof RequestError && error.status === 403 && /not accessible by integration/i.test(error.message)) return undefined;
                throw error;
            });
        },
        async githubLogin(accountId: string): Promise<string | null> {
            const client = await octokit();
            return client.request('GET /user/{account_id}', { account_id: Number(accountId) }).then(
                ({ data }) => data.login,
                (error) => {
                    if (error instanceof RequestError && error.status === 404) return null;
                    throw error;
                }
            );
        },
        async organizationMembership(organization: string, login: string): Promise<Membership> {
            const client = await octokit();
            return client.request('GET /orgs/{org}/members/{username}', { org: organization, username: login, request: { redirect: 'manual' } }).then(
                ({ status }) => ((status as number) === 204 ? 'member' : 'unknown'),
                (error) => {
                    if (error instanceof RequestError && error.status === 404) return 'not_member';
                    throw error;
                }
            );
        },
        async access(): Promise<InstalledAccess> {
            const [{ data: own }, { data: installation }] = await Promise.all([
                app.octokit.request('GET /app'),
                app.octokit.request('GET /app/installations/{installation_id}', { installation_id: installationId }),
            ]);
            return { checks: compareAccess(own as AppGrants, installation as AppGrants), installationUrl: installation.html_url };
        },
    } satisfies GitHubClient & { octokit: typeof octokit; repositories: () => Promise<Repository[]> };
}
