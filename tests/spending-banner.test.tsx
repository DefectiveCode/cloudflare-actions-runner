import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => false }));

const { SpendingBanner } = await import('../app/components/dashboard/spending-banner');

const render = (spent: number) => renderToStaticMarkup(<SpendingBanner spending={{ cap: 10, spent, resetsAt: '2027-01-01T00:00:00Z' }} />);

test('the banner warns at 80 percent and says when jobs resume once the cap is reached', () => {
    expect(render(7.99)).toBe('');
    expect(render(8)).toContain('$8.00 of your $10.00 cap');
    expect(render(10)).toContain('Spending cap reached — new jobs wait until 01 Jan 2027 00:00:00 UTC or until you raise the cap.');
});
