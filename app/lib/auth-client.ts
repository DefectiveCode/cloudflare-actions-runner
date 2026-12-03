import { createAuthClient } from 'better-auth/client';
import { signInPath } from './session';

export const authClient = createAuthClient();

type Result = { error: { status: number; message?: string } | null };

export async function authenticated(request: Promise<Result>, refused?: string): Promise<void> {
    const { error } = await request;
    if (!error) return;
    if (error.status === 429) throw new Error('Too many attempts. Try again later.');
    throw new Error((error.status === 401 && refused) || error.message);
}

export const signInWithGitHub = () => authenticated(authClient.signIn.social({ provider: 'github', callbackURL: '/', errorCallbackURL: signInPath }));

export const linkGitHub = () =>
    authenticated(authClient.linkSocial({ provider: 'github', callbackURL: location.pathname, errorCallbackURL: signInPath }));
