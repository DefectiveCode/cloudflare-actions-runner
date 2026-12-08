import { DurableObject } from 'cloudflare:workers';
import { containerInstance, type Profile } from '../lib/cloudflare';
import type { RunnerDownload } from '../lib/runner-version';
import { installation } from './coordinator';
import type { Env } from './env';
import { exitText } from '../lib/runner-log';
import { runnerLogAddress, type RunnerLogBinding } from './runner-log';

type Launch = { lifetimeMs: number };

const reportWindowMs = 20 * 1000;
const inactivityCapMs = 6 * 60 * 60 * 1000;
const inactivityTimeout = (lifetimeMs: number) => Math.min(lifetimeMs, inactivityCapMs);

export class Runner extends DurableObject<Env> {
    protected reportedAt = 0;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        const container = ctx.container;
        if (!container?.running) return;

        void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(inactivityTimeout(ctx.storage.kv.get<Launch>('launch')!.lifetimeMs)));
        ctx.waitUntil(this.observeExit(container));
    }

    async start(jitConfig: string, profile: Profile, lifetimeMs: number, stopBy?: number, download?: RunnerDownload) {
        const storage = this.ctx.storage;
        const claimed = await storage.transaction(async (txn) => {
            if (await txn.get('launch')) return false;
            await txn.put('launch', { lifetimeMs } satisfies Launch);
            if (stopBy) await txn.setAlarm(stopBy);
            return true;
        });
        if (!claimed) return;
        await storage.sync();
        if (storage.kv.get('stopped') || (stopBy && Date.now() >= stopBy)) return;

        if (download) storage.kv.put('downloadVersion', download.version);
        const container = this.ctx.container!;
        container.start({
            image: container.images.base,
            instance: containerInstance(profile),
            env: {
                ACTIONS_RUNNER_INPUT_JITCONFIG: jitConfig,
                ACTIONS_RUNNER_RETURN_VERSION_DEPRECATED_EXIT_CODE: '1',
                ACTIONS_RUNNER_PRINT_LOG_TO_STDOUT: '0',
                ...(download && {
                    RUNNER_DOWNLOAD_VERSION: download.version,
                    RUNNER_DOWNLOAD_SHA256: download.sha256,
                    RUNNER_DOWNLOAD_SECONDS: String(download.seconds),
                    ...(download.expired && { RUNNER_BUILT_IN_EXPIRED: '1' }),
                }),
            },
            enableInternet: true,
        });
        this.ctx.waitUntil(this.observeExit(container));
        const { RunnerLog } = this.ctx.exports as unknown as { RunnerLog: RunnerLogBinding };
        await container.interceptOutboundHttp(runnerLogAddress, RunnerLog({ props: { name: this.ctx.id.name! } }));
        await container.setInactivityTimeout(inactivityTimeout(lifetimeMs));
    }

    async alarm() {
        await this.destroyContainer();
        await this.ctx.storage.deleteAll();
    }

    async report(log: string, final: boolean) {
        if (final) {
            if (this.ctx.storage.kv.get('finalReported')) return;
            this.ctx.storage.kv.put('finalReported', true);
        } else if (Date.now() - this.reportedAt < reportWindowMs) return;
        this.reportedAt = Date.now();
        await installation(this.env).saveRunnerLog(this.ctx.id.name!, log, final);
    }

    async reportDownload(downloaded: boolean) {
        if (!this.ctx.storage.kv.get('downloadVersion') || this.ctx.storage.kv.get('downloadReported')) return;
        this.ctx.storage.kv.put('downloadReported', true);
        await installation(this.env).recordDownload(this.ctx.id.name!, this.ctx.storage.kv.get<string>('downloadVersion')!, downloaded);
    }

    async isRunning() {
        return this.ctx.container!.running;
    }

    async stop(stopBy?: number) {
        const storage = this.ctx.storage;
        storage.kv.put('stopped', true);
        if (stopBy) await storage.setAlarm(stopBy);
        await storage.sync();
        await this.destroyContainer();
    }

    protected async destroyContainer() {
        const container = this.ctx.container!;
        if (container.running) await container.destroy();
    }

    protected async observeExit(container: Container) {
        const exit = (error?: Error) => (container.running ? undefined : installation(this.env).exited(this.ctx.id.name!, error && exitText(error)));
        await container.monitor().then(() => exit(), exit);
    }
}
