import handler from '@tanstack/react-start/server-entry';
import { route } from './server/route';
import type { Env } from './server/env';

export { RunnerContainer } from './server/container';
export { Coordinator } from './server/coordinator';

export default {
    fetch: (request: Request, env: Env) => route(request, env, (r) => handler.fetch(r)),
} satisfies ExportedHandler<Env>;
