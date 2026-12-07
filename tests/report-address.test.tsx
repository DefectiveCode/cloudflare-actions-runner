import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));
mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));

const { ReportAddress } = await import('../app/components/email/report-settings');
const { emailSettings } = await import('../app/lib/playground/settings');

const render = (changes: object) =>
    renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
            <ReportAddress settings={emailSettings({ enabled: true, address: 'octocat@example.com', ...changes })} />
        </QueryClientProvider>
    );

const labelRow = (markup: string) => markup.slice(markup.indexOf('<label'), markup.indexOf('<input'));

test('with no address there is no badge and no confirmation line', () => {
    const markup = render({ address: null });
    expect(markup).not.toContain('Confirmed');
    expect(markup).not.toContain('Waiting for confirmation');
    expect(markup).not.toContain('We sent a link');
    expect(markup).not.toContain('Resend');
});

test('waiting shows a warning badge beside the label and a Resend line under the field', () => {
    const markup = render({ verified: false });
    expect(labelRow(markup)).toContain('Waiting for confirmation');
    expect(labelRow(markup)).toContain('bg-warning-surface');
    expect(markup).toContain('We sent a link to octocat@example.com.');
    expect(markup).toContain('>Resend</button>');
    expect(markup.indexOf('We sent a link')).toBeGreaterThan(markup.indexOf('<input'));
});

test('confirmed shows a success badge beside the label and nothing else', () => {
    const markup = render({ verified: true });
    expect(labelRow(markup)).toContain('Confirmed');
    expect(labelRow(markup)).toContain('bg-success-surface');
    expect(markup).not.toContain('We sent a link');
    expect(markup).not.toContain('Resend');
});

test('while email is off the badge waits but no link was sent, so there is no Resend', () => {
    const markup = render({ enabled: false, verified: false });
    expect(labelRow(markup)).toContain('Waiting for confirmation');
    expect(markup).toContain('The test email includes your confirmation link.');
    expect(markup).not.toContain('Resend');
});

test('the input is described by the confirmation badge, so the state is announced on focus', () => {
    const markup = render({ verified: false });
    const described = /<input[^>]*aria-describedby="([^"]+)"/.exec(markup)![1].split(' ');
    const id = described.find((value) => value.endsWith('-status'))!;
    expect(id).toBeDefined();
    expect(markup).toMatch(new RegExp(`id="${id}"[^>]*>(<[^>]+>)*Waiting for confirmation`));
    expect(/<input[^>]*aria-describedby/.test(render({ address: null }))).toBe(true);
    expect(render({ address: null })).not.toContain('-status"');
});
