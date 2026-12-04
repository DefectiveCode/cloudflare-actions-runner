import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { chmod, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const entrypoint = resolve('container/entrypoint.sh');
const directories: string[] = [];
let served: Uint8Array<ArrayBuffer> | 'never';
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
    server = Bun.serve({
        port: 0,
        idleTimeout: 0,
        fetch: () => (served === 'never' ? new Promise<Response>(() => {}) : new Response(served)),
    });
});
afterAll(() => server.stop(true));
afterEach(() => Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

async function script(path: string, body: string) {
    await Bun.write(path, `#!/usr/bin/env bash\n${body}\n`);
    await chmod(path, 0o755);
}

async function install(root: string, version: string) {
    await mkdir(join(root, 'bin'), { recursive: true });
    await mkdir(join(root, 'externals'), { recursive: true });
    await Bun.write(join(root, 'bin/version'), version);
    await script(join(root, 'run.sh'), 'echo "ran $(cat bin/version)"');
}

async function archive(prepare: (root: string) => Promise<unknown>) {
    const root = await mkdtemp(join(tmpdir(), 'release-'));
    directories.push(root);
    await prepare(root);
    const packed = Bun.spawn(['tar', 'czf', '-', '-C', root, '.'], { stdout: 'pipe' });
    return new Uint8Array(await new Response(packed.stdout).arrayBuffer());
}

async function boot(env: Record<string, string> = {}, runner?: string) {
    const root = await mkdtemp(join(tmpdir(), 'entrypoint-'));
    directories.push(root);
    const [home, fake, temporary] = ['home', 'fake', 'tmp'].map((name) => join(root, name));
    await Promise.all([fake, temporary].map((path) => mkdir(path)));
    await install(home, 'built-in');
    if (runner) await script(join(home, 'run.sh'), runner);
    await script(join(fake, 'sudo'), 'exit 0');
    await script(join(fake, 'docker'), 'exit 0');
    await script(
        join(fake, 'curl'),
        `case "$*" in
*192.0.2.1*) { echo "--- $*"; cat; } >> "${temporary}/sent" ;;
*) args=(); for argument in "$@"; do [[ $argument == https://github.com/* ]] && argument="${server.url}"; args+=("$argument"); done
   exec "${Bun.which('curl')}" "\${args[@]}" ;;
esac`
    );
    const started = Date.now();
    const run = Bun.spawn(['bash', entrypoint], {
        cwd: home,
        env: { PATH: `${fake}:${process.env.PATH}`, TMPDIR: temporary, ...env },
        stdout: 'ignore',
        stderr: 'ignore',
    });
    const code = await run.exited;
    const read = (path: string) => Bun.file(path).text();
    return {
        code,
        seconds: (Date.now() - started) / 1000,
        log: await read(join(temporary, 'runner.log')),
        sent: await read(join(temporary, 'sent')).catch(() => ''),
        built: () => read(join(home, 'bin/version')),
    };
}

const download = (bytes: Uint8Array) => ({
    RUNNER_DOWNLOAD_VERSION: '9.9.9',
    RUNNER_DOWNLOAD_SHA256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    RUNNER_DOWNLOAD_SECONDS: '2',
});

test('a download that stalls is abandoned within its budget and the built-in runner starts', async () => {
    served = 'never';
    const result = await boot(download(new Uint8Array()));
    expect(result.seconds).toBeLessThan(10);
    expect(result.log).toContain('could not be downloaded');
    expect(result.log).toContain('ran built-in');
    expect(result.log).not.toContain('Downloaded runner');
}, 20_000);

test('a verified release that unpacks completely replaces the built-in runner', async () => {
    served = await archive((root) => install(root, 'latest'));
    const result = await boot(download(served));
    expect(result.log).toContain('Downloaded runner 9.9.9');
    expect(result.log).toContain('ran latest');
}, 20_000);

test('an archive that fails to unpack or lacks the runner leaves the built-in install untouched', async () => {
    const whole = await archive(async (root) => {
        await install(root, 'latest');
        await Bun.write(join(root, 'externals/node'), crypto.getRandomValues(new Uint8Array(60_000)));
    });
    const truncated = whole.slice(0, Math.floor(whole.length / 2));
    const incomplete = await archive((root) => Bun.write(join(root, 'readme'), 'no runner here'));
    for (const bytes of [truncated, incomplete]) {
        served = bytes;
        const result = await boot(download(bytes));
        expect(await result.built()).toBe('built-in');
        expect(result.log).toContain('ran built-in');
        expect(result.log).not.toContain('Downloaded runner');
    }
}, 20_000);

test('the container’s own log files stay bounded however much the runner writes', async () => {
    const result = await boot({}, "head -c 3000000 /dev/zero | tr '\\0' x; echo; echo last-line; sleep 8");
    expect(result.log.length).toBeLessThan(1_100_000);
    expect(result.log).toContain('last-line');
}, 20_000);

test('the outcome of a download is posted before the runner starts, and an expired built-in runner is named', async () => {
    served = await archive((root) => install(root, 'latest'));
    const downloaded = await boot(download(served));
    expect(downloaded.sent).toContain('X-Runner-Download: ok');

    const failed = await boot({ ...download(new Uint8Array()), RUNNER_BUILT_IN_EXPIRED: '1' });
    expect(failed.sent).toContain('X-Runner-Download: failed');
    expect(failed.log).toContain('past GitHub’s support cutoff');
}, 20_000);
