import { memoize } from 'es-toolkit';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env';

const signingKeys = memoize((teamDomain: string) => createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`)));

export async function accessGranted(request: Request, { ACCESS_AUD, ACCESS_TEAM_DOMAIN }: Env) {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token || !ACCESS_TEAM_DOMAIN) return false;
    return jwtVerify(token, signingKeys(ACCESS_TEAM_DOMAIN), { issuer: ACCESS_TEAM_DOMAIN, audience: ACCESS_AUD, algorithms: ['RS256'] }).then(
        () => true,
        (error: Error) => {
            console.error('Access token refused', error.message);
            return false;
        }
    );
}
