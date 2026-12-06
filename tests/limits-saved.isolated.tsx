import { expect, mock, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://127.0.0.1/settings/limits' });

const chain = () => {
    const builder = {
        middleware: () => builder,
        validator: () => builder,
        server: () => builder,
        client: () => builder,
        handler: () => async () => undefined,
    };
    return builder;
};
mock.module('@tanstack/react-start', () => ({
    createServerFn: () => chain(),
    createMiddleware: () => chain(),
    createServerOnlyFn: (fn: unknown) => fn,
    useServerFn: (fn: unknown) => fn,
}));
mock.module('@tanstack/react-start/server', () => ({
    deleteCookie: () => undefined,
    getRequestHeader: () => undefined,
    getRequestUrl: () => undefined,
    setCookie: () => undefined,
    setResponseStatus: () => undefined,
}));
mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));

const { useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { LimitsForm } = await import('../app/components/dashboard/limits-form');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { releaseLimits } = await import('../app/lib/limits');

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

function Page() {
    const [limits, setLimits] = useState(releaseLimits);
    return <LimitsForm limits={limits} onSaved={() => setLimits({ ...limits, concurrent: limits.concurrent + 1 })} submitLabel="Save limits" />;
}

test('the saved status survives the form remounting with the saved values, and clears when the form is edited', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    createRoot(host).render(
        <QueryClientProvider client={new QueryClient()}>
            <TooltipProvider>
                <Page />
            </TooltipProvider>
        </QueryClientProvider>
    );
    await settle();
    const first = host.querySelector('form')!;
    first.requestSubmit();
    await settle(100);
    expect(host.querySelector('form')).not.toBe(first);
    expect(host.querySelector('[role=status]')?.textContent).toBe('Limits saved.');
    const input = host.querySelector<HTMLInputElement>('input[name=concurrent]')!;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(host.querySelector('[role=status]')?.textContent).toBe('');
});
