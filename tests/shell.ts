import { chmod } from 'node:fs/promises';

export async function script(path: string, body: string) {
    await Bun.write(path, `#!/usr/bin/env bash\n${body}\n`);
    await chmod(path, 0o755);
}
