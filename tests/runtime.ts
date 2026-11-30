import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Coordinator } from '../app/server/coordinator';

type Options = Parameters<typeof convertV4MiniflareOptions>[0];

const config = Bun.JSONC.parse(await Bun.file('wrangler.jsonc').text()) as { compatibility_date: string; compatibility_flags: string[] };

export const password = 'correct horse battery';

export async function bundle(entrypoint: string) {
    const build = await Bun.build({ entrypoints: [entrypoint], target: 'node', external: ['cloudflare:*'] });
    return build.outputs[0].text();
}

export function start(script: string, options: Record<string, unknown>) {
    return new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            script,
            cf: false,
            compatibilityDate: config.compatibility_date,
            compatibilityFlags: config.compatibility_flags,
            ...options,
        } as Options)
    );
}

export async function coordinator(runtime: Miniflare, name = 'installation') {
    return (await runtime.getDurableObjectNamespace('COORDINATOR')).getByName(name) as unknown as Coordinator;
}

export async function claim(runtime: Miniflare, name?: string) {
    const owner = await coordinator(runtime, name);
    const { code } = await owner.issueSetupCode();
    const { token } = (await owner.claim(code!, password, 'owner')) as { token: string };
    return { owner, token };
}
