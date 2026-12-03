import { redirect } from '@tanstack/react-router';
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { deleteCookie, getRequestHeader, getRequestUrl, setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { sessionCookie, signInPath } from './session';
import type { Member } from './team';
import { uninstallSchema } from './uninstall';
import { installation, type SignInOptions } from '../server/coordinator';
import type { Env } from '../server/env';

const cookieOptions = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const;

const bindings = () => env as unknown as Env;
const coordinator = () => installation(bindings());
const client = () => getRequestHeader('cf-connecting-ip') ?? 'unknown';

const logSetupCode = (code: string) => console.log(`Setup code: ${code}`);

const signInOptions = async (): Promise<SignInOptions> => {
    const { github } = await coordinator().signInOptions();
    return { github };
};

export const requireMember = createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const found = await coordinator().member(getRequestHeader('cookie') ?? '', getRequestUrl().origin);
    if (!found) throw redirect({ to: signInPath });
    const { id, sessionId, role, name, image, github, password } = found;
    const member: Member = { id, sessionId, role, name, image, github, password };
    return next({ context: { member } });
});

export const requireAdmin = createMiddleware({ type: 'function' })
    .middleware([requireMember])
    .server(({ next, context }) => {
        if (context.member.role !== 'admin') {
            setResponseStatus(403);
            throw new Error('Only an admin can do that.');
        }
        return next();
    });

export const verifyMember = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(async ({ context }) => ({
        member: context.member,
        githubAvailable: (await signInOptions()).github,
        resetOwnerEnabled: bindings().RESET_OWNER === 'true',
    }));

export const getGate = createServerFn({ method: 'GET' }).handler(async () => {
    const { claimed, code } = await coordinator().issueSetupCode();
    if (code) logSetupCode(code);
    return { claimed, ...(await signInOptions()) };
});

export const requestSetupCode = createServerFn({ method: 'POST' }).handler(async () => {
    const result = await coordinator().requestSetupCode(client());
    if ('error' in result) {
        setResponseStatus(result.error === 'limited' ? 429 : 401);
        throw new Error(result.error === 'limited' ? 'Too many attempts. Try again in 15 minutes.' : 'This installation is already claimed.');
    }
    logSetupCode(result.code);
});

export const getRegisteredApp = createServerFn({ method: 'GET' })
    .middleware([requireAdmin])
    .handler(async () => {
        const { app } = await coordinator().registeredApp();
        return { app };
    });

export const uninstall = createServerFn({ method: 'POST' })
    .middleware([requireAdmin])
    .validator(uninstallSchema)
    .handler(async () => {
        const result = await coordinator().uninstall();
        deleteCookie(sessionCookie, cookieOptions);
        return { app: result.app };
    });
