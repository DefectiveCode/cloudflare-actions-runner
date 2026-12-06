import { writeFile } from 'node:fs/promises';

export const script = (path: string, body: string) => writeFile(path, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
