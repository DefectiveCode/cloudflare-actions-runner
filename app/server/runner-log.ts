import { WorkerEntrypoint } from 'cloudflare:workers';
import { cleanRunnerLog, runnerLogLimit } from '../lib/runner-log';
import type { Env } from './env';

export const runnerLogAddress = '192.0.2.1';

type Props = { name: string };

export type RunnerLogBinding = (options: { props: Props }) => Fetcher;

async function readCapped(request: Request) {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for await (const chunk of request.body ?? []) {
        chunks.push(chunk.subarray(0, runnerLogLimit - size));
        size += chunk.byteLength;
        if (size >= runnerLogLimit) break;
    }
    return new Blob(chunks).text();
}

export class RunnerLog extends WorkerEntrypoint<Env, Props> {
    async fetch(request: Request) {
        if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
        const runner = this.env.RUNNERS.getByName(this.ctx.props.name);
        const download = request.headers.get('X-Runner-Download');
        if (download) await runner.reportDownload(download === 'ok');
        else await runner.report(cleanRunnerLog(await readCapped(request)), request.headers.has('X-Runner-Final'));
        return new Response(null, { status: 204 });
    }
}
