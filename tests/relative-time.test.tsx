import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('~/lib/now', () => ({ useNow: (snapshotAt: string) => snapshotAt }));
mock.module('~/lib/member', () => ({ useMember: () => ({ timezone: 'Asia/Tokyo' }), useIsAdmin: () => true }));

const { RelativeTime } = await import('../app/components/app/relative-time');

test('a relative time renders from the snapshot, so the server and the first client render agree, and carries the exact time in the viewer’s zone', () => {
    const markup = renderToStaticMarkup(<RelativeTime value="2026-12-02T12:00:00Z" since="2026-12-05T12:30:00Z" />);
    expect(markup).toBe('<time dateTime="2026-12-02T12:00:00Z" title="02 Dec 2026 21:00:00 GMT+9">3 days ago</time>');
    expect(renderToStaticMarkup(<RelativeTime value="2026-12-02T12:00:00Z" since="2026-12-05T12:30:00Z" />)).toBe(markup);
});

test('without a snapshot the server renders the exact time, which hydration matches, and the relative text only follows after mount', () => {
    const markup = renderToStaticMarkup(<RelativeTime value="2026-12-02T12:00:00Z" />);
    expect(markup).toContain('>02 Dec 2026 21:00:00 GMT+9</time>');
    expect(markup).not.toContain('ago');
    expect(renderToStaticMarkup(<RelativeTime value="2026-12-02T12:00:00Z" />)).toBe(markup);
});
