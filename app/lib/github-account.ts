export type GitHubAccount = { login: string; name: string; avatar: string };

export type OrganizationLookup = ({ state: 'found' } & GitHubAccount) | { state: 'user' } | { state: 'missing' };

type Profile = { login: string; name?: string | null; avatar_url: string; type: string };

export const loginPattern = /^[a-z\d][a-z\d-]{0,38}$/i;

async function read(path: string, request: typeof fetch): Promise<Profile | null> {
    const response = await request(`https://api.github.com${path}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (response.status === 404) return null;
    if (response.status === 403 || response.status === 429) throw new Error('GitHub is limiting lookups from your network. Try again later.');
    if (!response.ok) throw new Error('GitHub could not be reached. Try again.');
    return response.json();
}

export async function lookUpOrganization(login: string, request: typeof fetch = fetch): Promise<OrganizationLookup> {
    const organization = await read(`/orgs/${encodeURIComponent(login)}`, request);
    if (organization) {
        return { state: 'found', login: organization.login, name: organization.name || organization.login, avatar: organization.avatar_url };
    }
    const account = await read(`/users/${encodeURIComponent(login)}`, request);
    return { state: account?.type === 'User' ? 'user' : 'missing' };
}
