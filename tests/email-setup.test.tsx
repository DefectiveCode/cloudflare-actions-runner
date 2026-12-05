import { expect, mock, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../app/components/ui/tooltip';

mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => true }));
mock.module('~/lib/email-actions', () => ({
    addressSchema: {},
    senderSchema: {},
    emailSettingsQuery: () => ({ queryKey: ['email-settings'] }),
    saveReportAddress: () => {},
    saveReportSubscriptions: () => {},
    saveEmailSender: () => {},
    sendTestEmail: () => {},
}));

const { EmailSetupFlow } = await import('../app/components/email/email-setup');

const render = (query: object) => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    return renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <EmailSetupFlow query={query as never} recipient />
                </TooltipProvider>
            </RouterContextProvider>
        </QueryClientProvider>
    );
};

test('a failed settings query keeps the DNS walkthrough and offers a retry in place of the sender', () => {
    const markup = render({ data: undefined, error: new Error('Settings could not be read'), refetch: () => {} });

    for (const shown of ['Pick a sending subdomain', 'cf-bounce', 'Settings could not be read', 'Try again']) expect(markup).toContain(shown);
    expect(markup).not.toContain('Sending domain');
    expect(markup).toContain('p=none');
    expect(markup).toContain('Locked');
    expect(markup).toContain('Unlocked');
});

test('the walkthrough follows the dashboard: zone and subdomain, verify records, activate, then enabled and configured', () => {
    const markup = render({ data: undefined, error: null, refetch: () => {} });
    const text = markup
        .replace(/<[^>]+>/g, '')
        .replaceAll('&#x27;', "'")
        .replaceAll('&quot;', '"');
    const shown = [
        'Onboard Domain',
        'Select domain',
        'Zone',
        'Subdomain',
        'Leave blank to use the top level',
        'Continue',
        'Verify DNS records',
        'Activate',
        'Sending status',
        'Enabled',
        'DNS records',
        'Configured',
        'route1.mx.cloudflare.net',
        'route2.mx.cloudflare.net',
        'route3.mx.cloudflare.net',
        '_dmarc.runners.example.com',
        "main domain's mail policy is untouched",
    ];

    expect(shown.filter((phrase) => !text.includes(phrase))).toEqual([]);
    expect(text).not.toContain('Done');
});

test('the sender asks only for the sending domain and says the address emails come from', () => {
    const data = { enabled: false, domain: 'runners.example.com', timeZone: 'UTC', address: null, verified: false, suggested: null };
    const markup = render({ data: { ...data, subscriptions: { weekly: false, daily: false, upgrade: true } }, error: null, refetch: () => {} });

    expect(markup).toContain('Sending domain');
    expect(markup).toContain('value="runners.example.com"');
    expect(markup).toContain('runners@runners.example.com');
    expect(markup).toContain('domain you onboarded above');
    expect(markup).not.toContain('From address');
});
