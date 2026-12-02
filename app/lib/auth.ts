import { redirect } from '@tanstack/react-router';
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { deleteCookie, getCookie, getRequestHeader, setCookie, setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { claimSchema, signInSchema } from './claim';
import { sessionCookie } from './session';
import { uninstallSchema } from './uninstall';
import { installation, sessionSeconds, type SignedIn } from '../server/coordinator';
import type { Env } from '../server/env';

const cookieOptions = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const;

const bindings = () => env as unknown as Env;
const coordinator = () => installation(bindings());
const client = () => getRequestHeader('cf-connecting-ip') ?? 'unknown';

function reject(error: 'refused' | 'limited', refused: string): never {
    setResponseStatus(error === 'limited' ? 429 : 401);
    throw new Error(error === 'limited' ? 'Too many attempts. Try again in 15 minutes.' : refused);
}

function startSession(result: SignedIn, refused: string): void {
    if ('error' in result) reject(result.error, refused);
    setCookie(sessionCookie, result.token, { ...cookieOptions, maxAge: sessionSeconds });
}

const logSetupCode = (code: string) => console.log(`Setup code: ${code}`);

export const requireOwner = createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const token = getCookie(sessionCookie);
    if (!token || !(await coordinator().session(token))) throw redirect({ to: '/sign-in' });
    return next();
});

export const verifyOwner = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(() => ({ resetOwnerEnabled: bindings().RESET_OWNER === 'true' }));

export const getGate = createServerFn({ method: 'GET' }).handler(async () => {
    const { claimed, code } = await coordinator().issueSetupCode();
    if (code) logSetupCode(code);
    return { claimed };
});

export const requestSetupCode = createServerFn({ method: 'POST' }).handler(async () => {
    const result = await coordinator().requestSetupCode(client());
    if ('error' in result) reject(result.error, 'This installation is already claimed.');
    logSetupCode(result.code);
});

export const claimInstallation = createServerFn({ method: 'POST' })
    .validator(claimSchema)
    .handler(async ({ data }) => {
        startSession(
            await coordinator().claim(data.code, data.password, client()),
            'That setup code is not valid. Use the newest one in your Worker logs.'
        );
    });

export const signIn = createServerFn({ method: 'POST' })
    .validator(signInSchema)
    .handler(async ({ data }) => {
        startSession(await coordinator().signIn(data.password, client()), 'Wrong password.');
    });

export const signOut = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .handler(async () => {
        await coordinator().signOut(getCookie(sessionCookie)!);
        deleteCookie(sessionCookie, cookieOptions);
    });

export const getRegisteredApp = createServerFn({ method: 'GET' })
    .middleware([requireOwner])
    .handler(async () => {
        const { app } = await coordinator().registeredApp();
        return { app };
    });

export const uninstall = createServerFn({ method: 'POST' })
    .middleware([requireOwner])
    .validator(uninstallSchema)
    .handler(async () => {
        const result = await coordinator().uninstall();
        deleteCookie(sessionCookie, cookieOptions);
        return { app: result.app };
    });
