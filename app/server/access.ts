import { memoize } from 'es-toolkit';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env';

const signingKeys = memoize((teamDomain: string) => createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`)));

const required = 'Cloudflare Access sign-in is required.';

export async function accessRefusal(request: Request, { ACCESS_AUD, ACCESS_TEAM_DOMAIN }: Env) {
    if (!ACCESS_AUD && !ACCESS_TEAM_DOMAIN) return;
    if (!ACCESS_AUD || !ACCESS_TEAM_DOMAIN) return 'Set both ACCESS_AUD and ACCESS_TEAM_DOMAIN, or neither.';
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) return required;
    return jwtVerify(token, signingKeys(ACCESS_TEAM_DOMAIN), {
        issuer: ACCESS_TEAM_DOMAIN,
        audience: ACCESS_AUD,
        algorithms: ['RS256'],
        requiredClaims: ['exp'],
    }).then(
        () => undefined,
        (error: Error) => {
            console.error('Access token refused', error.message);
            return required;
        }
    );
}
