import { redirect } from '@tanstack/react-router';
import { createMiddleware, createServerFn } from '@tanstack/react-start';
import { deleteCookie, getCookie, getRequestHeader, getRequestUrl, setCookie, setResponseStatus } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';
import { claimSchema } from './claim';
import { claimCookie, sessionCookie, signInPath } from './session';
import type { Member } from './team';
import { uninstallSchema } from './uninstall';
import { installation } from '../server/coordinator';
import type { Env } from '../server/env';

const cookieOptions = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const;

const bindings = () => env as unknown as Env;
const coordinator = () => installation(bindings());
const client = () => getRequestHeader('cf-connecting-ip') ?? 'unknown';

const logSetupCode = (code: string) => console.log(`Setup code: ${code}`);

async function currentMember(): Promise<Member | null> {
    const found = await coordinator().member(getRequestHeader('cookie') ?? '', getRequestUrl().origin);
    if (!found) return null;
    const { id, sessionId, role, name, image } = found;
    return { id, sessionId, role, name, image };
}

function forbid(message: string): never {
    setResponseStatus(403);
    throw new Error(message);
}

const adminOnlyMessage = 'Only an admin can do that.';

export const requireMember = createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const member = await currentMember();
    if (!member) throw redirect({ to: signInPath });
    return next({ context: { member } });
});

export const requireAdmin = createMiddleware({ type: 'function' })
    .middleware([requireMember])
    .server(({ next, context }) => {
        if (context.member.role !== 'admin') forbid(adminOnlyMessage);
        return next();
    });

export const requireAppCreator = createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const member = await currentMember();
    if (member) {
        if (member.role !== 'admin') forbid(adminOnlyMessage);
        return next({ context: { stateOwner: member.sessionId } });
    }
    const claim = await coordinator().claimant(getCookie(claimCookie) ?? '');
    if (!claim) throw redirect({ to: signInPath });
    if (claim.github) forbid('The GitHub App already exists. Sign in with GitHub.');
    return next({ context: { stateOwner: claim.id } });
});

export const verifyMember = createServerFn({ method: 'GET' })
    .middleware([requireMember])
    .handler(({ context }) => ({ member: context.member, resetOwnerEnabled: bindings().RESET_OWNER === 'true' }));

export const getGate = createServerFn({ method: 'GET' }).handler(async () => {
    const claim = await coordinator().claimant(getCookie(claimCookie) ?? '');
    if (claim) return { claimed: false, claiming: true, github: claim.github };
    const { claimed, code } = await coordinator().issueSetupCode();
    if (code) logSetupCode(code);
    const { github } = await coordinator().signInOptions();
    return { claimed, claiming: false, github };
});

function refuseCode(error: 'refused' | 'limited', refused: string): never {
    setResponseStatus(error === 'limited' ? 429 : 401);
    throw new Error(error === 'limited' ? 'Too many attempts. Try again in 15 minutes.' : refused);
}

export const requestSetupCode = createServerFn({ method: 'POST' }).handler(async () => {
    const result = await coordinator().requestSetupCode(client());
    if ('error' in result) refuseCode(result.error, 'This installation is already claimed.');
    logSetupCode(result.code);
});

export const redeemSetupCode = createServerFn({ method: 'POST' })
    .validator(claimSchema)
    .handler(async ({ data }) => {
        const result = await coordinator().redeemSetupCode(data.code, client());
        if ('error' in result) refuseCode(result.error, 'That setup code is not valid. Use the newest one in your Worker logs.');
        setCookie(claimCookie, result.token, { ...cookieOptions, expires: new Date(result.expiresAt) });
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
