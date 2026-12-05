import type { Page } from './pages';

type Hit = Readonly<{ key: string; branch: string; sha: string; prNumber: number | null }>;

const exactly = (query: string, { branch, sha, prNumber }: Hit) =>
    branch.toLowerCase() === query ||
    (prNumber !== null && query.replace(/^#/, '') === String(prNumber)) ||
    (query.length >= 4 && sha.toLowerCase().startsWith(query));

const titled = (query: string, { title }: Page) => title.toLowerCase().startsWith(query) || title.toLowerCase().split(' ').includes(query);

export function preselected(typed: string, pages: readonly Page[], hits: readonly Hit[] | undefined) {
    const query = typed.trim().toLowerCase();
    const whole = pages.find((page) => page.title.toLowerCase() === query);
    if (whole) return whole.to;
    const exact = hits?.find((hit) => exactly(query, hit));
    if (exact) return exact.key;
    const named = pages.find((page) => titled(query, page));
    if (named) return named.to;
    return hits && (hits[0]?.key ?? pages[0]?.to);
}
