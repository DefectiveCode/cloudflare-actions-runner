import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { lstat, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { script } from './shell';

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

async function install(root: string, version: string) {
    await mkdir(join(root, 'bin'), { recursive: true });
    await mkdir(join(root, 'externals'), { recursive: true });
    await Bun.write(join(root, 'bin/version'), version);
    await script(join(root, 'run.sh'), 'echo "ran $(cat "$(dirname "$0")/bin/version")"');
}

async function archive(prepare: (root: string) => Promise<unknown>) {
    const root = await mkdtemp(join(tmpdir(), 'release-'));
    directories.push(root);
    await prepare(root);
    const packed = Bun.spawn(['tar', 'czf', '-', '-C', root, '.'], { stdout: 'pipe' });
    return new Uint8Array(await new Response(packed.stdout).arrayBuffer());
}

type Boot = { env?: Record<string, string>; runner?: string; fakes?: Record<string, string>; errexit?: boolean; telemetry?: number };

async function boot({ env = {}, runner, fakes = {}, errexit = false, telemetry = 0 }: Boot = {}) {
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
*192.0.2.1*) { echo "--- $*"; case "$*" in *--data-binary*) cat ;; esac; } >> "${temporary}/sent"; exit ${telemetry} ;;
*) args=(); for argument in "$@"; do [[ $argument == https://github.com/* ]] && argument="${server.url}"; args+=("$argument"); done
   exec "${Bun.which('curl')}" "\${args[@]}" ;;
esac`
    );
    for (const [name, body] of Object.entries(fakes)) await script(join(fake, name), body);
    const started = Date.now();
    const run = Bun.spawn(errexit ? ['bash', '-e', entrypoint] : [entrypoint], {
        cwd: home,
        env: { PATH: `${fake}:${process.env.PATH}`, TMPDIR: temporary, ...env },
        stdout: 'ignore',
        stderr: 'ignore',
    });
    const code = await run.exited;
    const read = (path: string) => Bun.file(path).text();
    const optional = (path: string) => read(path).catch(() => '');
    return {
        code,
        seconds: (Date.now() - started) / 1000,
        log: (await optional(join(temporary, 'runner.log.1'))) + (await read(join(temporary, 'runner.log'))),
        sent: await optional(join(temporary, 'sent')),
        built: () => read(join(home, 'bin/version')),
        home,
        read: (path: string) => optional(join(home, path)),
    };
}

const download = (bytes: Uint8Array) => ({
    RUNNER_DOWNLOAD_VERSION: '9.9.9',
    RUNNER_DOWNLOAD_SHA256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    RUNNER_DOWNLOAD_SECONDS: '2',
});

test('a download that stalls is abandoned within its budget and the built-in runner starts', async () => {
    served = 'never';
    const result = await boot({ env: download(new Uint8Array()) });
    expect(result.seconds).toBeLessThan(10);
    expect(result.log).toContain('could not be downloaded');
    expect(result.log).toContain('ran built-in');
    expect(result.log).not.toContain('Downloaded runner');
}, 20_000);

test('a verified release runs from its own directory and leaves the built-in install as it was', async () => {
    served = await archive((root) => install(root, 'latest'));
    const result = await boot({ env: download(served) });
    expect(result.log).toContain('Downloaded runner 9.9.9');
    expect(result.log).toContain('ran latest');
    expect(await result.built()).toBe('built-in');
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
        const result = await boot({ env: download(bytes) });
        expect(await result.built()).toBe('built-in');
        expect(result.log).toContain('ran built-in');
        expect(result.log).not.toContain('Downloaded runner');
    }
}, 20_000);

test('the container’s own log files stay bounded however much the runner writes', async () => {
    const result = await boot({ runner: "head -c 3000000 /dev/zero | tr '\\0' x; echo; echo last-line; sleep 8" });
    expect(result.log.length).toBeLessThan(1_100_000);
    expect(result.log).toContain('last-line');
}, 20_000);

test('the outcome of a download is posted before the runner starts, and an expired built-in runner is named', async () => {
    served = await archive((root) => install(root, 'latest'));
    const downloaded = await boot({ env: download(served) });
    expect(downloaded.sent).toContain('X-Runner-Download: ok');

    const failed = await boot({ env: { ...download(new Uint8Array()), RUNNER_BUILT_IN_EXPIRED: '1' } });
    expect(failed.sent).toContain('X-Runner-Download: failed');
    expect(failed.log).toContain('past GitHub’s support cutoff');
}, 20_000);

test('no stage of a download starts once its budget is spent', async () => {
    served = await archive((root) => install(root, 'latest'));
    const result = await boot({
        env: { ...download(served), RUNNER_DOWNLOAD_SECONDS: '0' },
        fakes: Object.fromEntries(['sha256sum', 'tar'].map((name) => [name, 'echo "stage ran"'])),
    });
    expect(result.log).not.toContain('stage ran');
    expect(result.log).toContain('could not be downloaded');
    expect(result.log).toContain('ran built-in');
}, 20_000);

test('verification and unpacking share what is left of the download budget', async () => {
    served = await archive((root) => install(root, 'latest'));
    const result = await boot({ env: download(served), fakes: { sha256sum: 'exec sleep 30' } });
    expect(result.seconds).toBeLessThan(10);
    expect(result.log).toContain('ran built-in');
}, 20_000);

test('telemetry that fails never stops startup or replaces the runner’s exit status, even under errexit', async () => {
    served = await archive(async (root) => {
        await install(root, 'latest');
        await script(join(root, 'run.sh'), 'exit 3');
    });
    for (const errexit of [false, true]) {
        const result = await boot({ env: download(served), telemetry: 7, errexit });
        expect([errexit, result.code, result.log.includes('Downloaded runner')]).toEqual([errexit, 3, true]);
    }
}, 20_000);

test('the report sent on exit is marked final', async () => {
    const { sent } = await boot();
    expect(sent.trim().split('\n--- ').at(-1)).toContain('X-Runner-Final: 1');
}, 20_000);

test('lines written while the log is being bounded are not lost', async () => {
    const result = await boot({
        runner: 'head -c 1500000 /dev/zero | tr "\\0" x; echo; for number in $(seq 1 80); do echo "line-$number."; sleep 0.1; done',
        fakes: { tail: `${Bun.which('tail')} "$@"\ncase "$*" in "-c 65536"*) sleep 2 ;; esac` },
    });
    expect(Array.from({ length: 80 }, (_, index) => `line-${index + 1}.`).filter((line) => !result.log.includes(line))).toEqual([]);
}, 40_000);

test('a downloaded runner keeps its workspace and diagnostics in the built-in locations', async () => {
    served = await archive(async (root) => {
        await install(root, 'latest');
        await script(
            join(root, 'run.sh'),
            'root=$(dirname "$0"); mkdir -p "$root/_work/repo" "$root/_diag"; echo job > "$root/_work/repo/file"; echo trace > "$root/_diag/log"'
        );
    });
    const result = await boot({ env: download(served) });
    expect(await result.read('_work/repo/file')).toBe('job\n');
    expect(await result.read('_diag/log')).toBe('trace\n');
    expect((await lstat(join(result.home, 'latest/_work'))).isSymbolicLink()).toBe(true);
}, 20_000);
