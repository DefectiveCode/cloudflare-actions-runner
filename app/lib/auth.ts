import { redirect } from '@tanstack/react-router';
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { deleteCookie, getCookie, getRequestHeader, setCookie, setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { claimSchema, signInSchema } from './claim';
import { sessionSeconds, type SignedIn } from '../server/coordinator';
import type { Env } from '../server/runner';

const sessionCookie = '__Host-runner_session';
const cookieOptions = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const;

const bindings = () => env as unknown as Env;
const coordinator = () => bindings().COORDINATOR.getByName('installation');
const client = () => getRequestHeader('cf-connecting-ip') ?? 'unknown';

function startSession(result: SignedIn, refused: string): void {
    if ('token' in result) {
        setCookie(sessionCookie, result.token, { ...cookieOptions, maxAge: sessionSeconds });
        return;
    }
    setResponseStatus(result.error === 'limited' ? 429 : 401);
    throw new Error(result.error === 'limited' ? 'Too many attempts. Try again in 15 minutes.' : refused);
}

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
    if (code) console.log(`Setup code: ${code}`);
    return { claimed };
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
