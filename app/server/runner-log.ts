import { WorkerEntrypoint } from 'cloudflare:workers';
import { cleanRunnerLog } from '../lib/runner-log';
import { installation } from './coordinator';
import type { Env } from './env';

export const runnerLogAddress = '192.0.2.1';

type Props = { name: string };

export type RunnerLogBinding = (options: { props: Props }) => Fetcher;

export class RunnerLog extends WorkerEntrypoint<Env, Props> {
    async fetch(request: Request) {
        await installation(this.env).saveRunnerLog(this.ctx.props.name, cleanRunnerLog(await request.text()));
        return new Response(null, { status: 204 });
    }
}
