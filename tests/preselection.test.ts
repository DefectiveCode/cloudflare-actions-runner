import { expect, test } from 'bun:test';
import { matchingPages } from '../app/lib/pages';
import { preselected } from '../app/lib/preselection';

const hit = (key: string, values: { branch?: string; sha?: string; prNumber?: number } = {}) => ({
    key,
    branch: values.branch ?? 'main',
    sha: values.sha ?? 'f83a356604ae3c5d03e1b46ef4d1ca77d64a90b0',
    prNumber: values.prNumber ?? null,
});

const pick = (query: string, hits: ReturnType<typeof hit>[]) => preselected(query, matchingPages(query, true), hits);

test('a page is preselected only when the query is the start of its title or one of its words', () => {
    const jobs = [hit('job')];
    expect(
        ['build', 'workflow', 'runner', 'limits', 'Dashboard', 'guide', 'lim', 'spend', 'usage'].map((query) => [query, pick(query, jobs)])
    ).toEqual([
        ['build', 'job'],
        ['workflow', '/builder'],
        ['runner', 'job'],
        ['limits', '/settings/limits'],
        ['Dashboard', '/'],
        ['guide', '/setup'],
        ['lim', '/settings/limits'],
        ['spend', 'job'],
        ['usage', 'job'],
    ]);
});

test('an exact branch, pull request number or commit prefix beats a partial page match, not a whole title', () => {
    expect(pick('build', [hit('first'), hit('branch', { branch: 'build' })])).toBe('branch');
    expect(pick('workflow', [hit('first'), hit('branch', { branch: 'Workflow' })])).toBe('branch');
    expect(pick('limits', [hit('branch', { branch: 'limits' })])).toBe('/settings/limits');
    for (const query of ['12', '#12']) expect(pick(query, [hit('first', { prNumber: 120 }), hit('exact', { prNumber: 12 })])).toBe('exact');
    expect(pick('beef', [hit('first'), hit('commit', { sha: 'beef5678' })])).toBe('commit');
    expect(pick('bee', [hit('first'), hit('commit', { sha: 'beef5678' })])).toBe('first');
});

test('with no job result a matched page takes the selection, and while results load only a title match does', () => {
    expect(pick('spend', [])).toBe('/settings/limits');
    expect(pick('nothing at all', [])).toBeUndefined();
    expect(preselected('limits', matchingPages('limits', true), undefined)).toBe('/settings/limits');
    expect(preselected('spend', matchingPages('spend', true), undefined)).toBeUndefined();
});
