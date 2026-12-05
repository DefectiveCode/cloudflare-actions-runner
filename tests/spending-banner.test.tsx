import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

let admin = false;

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => admin }));

const { SpendingBanner } = await import('../app/components/dashboard/spending-banner');

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

const render = (spent: number) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <SpendingBanner spending={{ cap: 10, spent, resetsAt: '2027-01-01T00:00:00Z' }} />
        </RouterContextProvider>
    );

test('the banner warns at 80 percent and says when jobs resume once the cap is reached', () => {
    expect(render(7.99)).toBe('');
    expect(render(8)).toContain('$8.00 of your $10.00 cap');
    expect(render(10)).toContain('Spending cap reached — new jobs wait until 01 Jan 2027 00:00:00 UTC or until you raise the cap.');
});

test('a reached cap reads as danger, and the 80 percent warning does not', () => {
    expect(render(10)).toContain('bg-danger-surface');
    expect(render(8)).toContain('bg-warning-surface');
    expect(render(8)).not.toContain('bg-danger-surface');
});

test('an admin raises the cap through a link to its field, and a viewer gets the sentence without a link', () => {
    admin = false;
    expect(render(10)).not.toContain('<a ');
    admin = true;
    expect(render(10)).toMatch(/<a [^>]*href="\/settings\/limits#spendingCap"[^>]*>raise the cap<\/a>/);
    admin = false;
});
