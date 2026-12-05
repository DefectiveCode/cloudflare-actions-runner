import { expect, mock, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({
    url: 'http://127.0.0.1/playground',
    settings: { navigation: { disableMainFrameNavigation: true, disableChildFrameNavigation: true }, disableIframePageLoading: true },
});

const requests: string[] = [];
const invoked: string[] = [];

globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input instanceof Request ? input.url : input));
    return Response.json({ success: true });
}) as typeof fetch;
window.fetch = globalThis.fetch;

const chain = (kind: string) => {
    const builder = {
        middleware: () => builder,
        validator: () => builder,
        server: () => builder,
        client: () => builder,
        handler: (body: unknown) => async () => {
            invoked.push(`${kind} ${String(body).slice(0, 200)}`);
        },
    };
    return builder;
};

mock.module('@tanstack/react-start', () => ({
    createServerFn: () => chain('server function'),
    createMiddleware: () => chain('middleware'),
    createServerOnlyFn: (fn: unknown) => fn,
    useServerFn: (fn: unknown) => fn,
}));
const noop = () => undefined;
mock.module('@tanstack/react-start/server', () => ({
    deleteCookie: noop,
    getRequestHeader: noop,
    getRequestUrl: noop,
    setCookie: noop,
    setResponseStatus: noop,
}));
mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));

const { createRoot } = await import('react-dom/client');
const { QueryClient } = await import('@tanstack/react-query');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { Isolated } = await import('../app/components/playground/isolated');
const { sections } = await import('../app/components/playground/sections');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const controls = 'button, a[href], input[type=checkbox], summary, [role=radio], [role=tab], [role=menuitem], [role=option], [cmdk-item]';

const press = (element: HTMLElement) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
        element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
    }
    element.click();
};

const signOut = (element: Element) => element.textContent?.trim() === 'Sign out';

test('rendering and clicking through the playground calls no server function and sends no request', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const context = {
        member: { id: 'ada', sessionId: 's', role: 'admin' as const, name: 'Ada', image: null, timezone: 'UTC' },
        resetOwnerEnabled: false,
        queryClient: new QueryClient(),
    };
    const followed: string[] = [];
    document.addEventListener('click', (event) => {
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
        if (link && !event.defaultPrevented && new URL(link.href).origin === location.origin) followed.push(link.href);
    });
    const seen = new Set<string>();
    const messages = new Set<string>();
    const kind = (element: HTMLElement) => {
        const specimen = element.closest('[data-specimen]')?.getAttribute('data-specimen') ?? '';
        const role = element.getAttribute('role') ?? element.tagName;
        if (element.matches('[role=option], [cmdk-item]')) return `${specimen}|option`;
        const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\d+/g, '0').slice(0, 40);
        return `${specimen}|${role}|${name}`;
    };
    const escape = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const overlay = () => [...document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog], [role=menu], [role=listbox]')];
    const collect = () => {
        for (const alert of document.querySelectorAll('[role=alert]')) messages.add(alert.textContent ?? '');
    };
    const use = async (element: HTMLElement) => {
        const key = kind(element);
        if (seen.has(key) || !element.isConnected || signOut(element)) return false;
        seen.add(key);
        press(element);
        await settle();
        collect();
        return true;
    };

    for (const [id, , Section] of sections) {
        const root = createRoot(host);
        const content = () => (
            <div id={id}>
                <Section />
            </div>
        );
        root.render(
            <TooltipProvider>
                <Isolated context={context} content={content} />
            </TooltipProvider>
        );
        while (!host.querySelector(`#${id}`)) await settle();
        await settle();
        for (let pass = 0; pass < 2; pass++) {
            for (const element of host.querySelectorAll<HTMLElement>(controls)) {
                if (!(await use(element))) continue;
                for (const layer of overlay()) {
                    for (const input of layer.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')) {
                        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'uninstall');
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    await settle();
                    for (const inner of layer.querySelectorAll<HTMLElement>(controls)) await use(inner);
                }
                while (overlay().length) {
                    const open = overlay().length;
                    escape();
                    await settle();
                    if (overlay().length === open) break;
                }
            }
        }
        for (const form of host.querySelectorAll('form')) {
            form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
            await settle();
        }
        await settle();
        collect();
        root.unmount();
    }
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(seen.size).toBeGreaterThan(300);
    expect([...messages].join()).toContain('Playground: nothing is sent.');
    expect(invoked).toEqual([]);
    expect(requests).toEqual([]);
    expect(followed).toEqual([]);

    createRoot(host).render(
        <TooltipProvider>
            <Isolated context={context} content={sections.find(([id]) => id === 'chrome')![2]} />
        </TooltipProvider>
    );
    while (!host.querySelector('[aria-label="Account menu"]')) await settle();
    const account = host.querySelector<HTMLElement>('[aria-label="Account menu"]')!;
    press(account);
    await settle();
    press([...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(signOut)!);
    while (!requests.length) await settle();
    expect(requests).toEqual([expect.stringContaining('/api/auth/sign-out')]);
}, 600_000);
