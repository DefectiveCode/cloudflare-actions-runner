import { createAuthClient } from 'better-auth/client';
import { signInPath } from './session';

export const authClient = createAuthClient();

type Result = { error: { status: number; message?: string } | null };

export async function authenticated(request: Promise<Result>): Promise<void> {
    const { error } = await request;
    if (!error) return;
    throw new Error(error.status === 429 ? 'Too many attempts. Try again later.' : error.message);
}

export const signInWithGitHub = (callbackURL = '/') =>
    authenticated(authClient.signIn.social({ provider: 'github', callbackURL, errorCallbackURL: signInPath }));
