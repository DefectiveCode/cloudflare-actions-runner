import { version } from '../../package.json';
import { compareVersions } from './runner-version';

export const productRepository = 'DefectiveCode/cloudflare-actions-runner';

export type ProductRelease = Readonly<{ version: string; url: string }>;

export type ProductUpdate = Readonly<{ current: string; latest: string; url: string; repository: string | null }>;

export const githubSlug = (remote: string) => remote.trim().match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?\/?$/)?.[1];

export function productUpdate(release: ProductRelease | null, repository: string | undefined): ProductUpdate | null {
    if (!release || compareVersions(release.version, version) <= 0) return null;
    const own = repository && repository !== productRepository ? repository : null;
    return { current: version, latest: release.version, url: release.url, repository: own };
}
