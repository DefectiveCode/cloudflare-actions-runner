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
const { authClient } = await import('../app/lib/auth-client');
const { setupCodeExample } = await import('../app/lib/claim');
const { blockedMessage } = await import('../app/lib/playground/client');
const { uninstallWord } = await import('../app/lib/uninstall');

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const controls = 'button, a[href], input[type=checkbox], summary, [role=radio], [role=tab], [role=menuitem], [role=option], [cmdk-item]';
const layers = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]';
const longList = 20;

const entries: Record<string, string> = {
    login: 'octocat',
    code: setupCodeExample,
    organization: 'acme',
    name: 'acme-runners',
    domain: 'runners.example.com',
    address: 'octocat@example.com',
    confirmation: uninstallWord,
};

const press = (element: HTMLElement) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
        element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
    }
    element.click();
};

const specimenOf = (element: Element) =>
    `${element.closest('[data-section]')?.getAttribute('data-section')}/${element.closest('[data-specimen]')?.getAttribute('data-specimen')}`;
const valueOf = (element: Element) => element.getAttribute('data-value') ?? element.getAttribute('aria-label') ?? element.textContent ?? '';
const keyOf = (element: Element, owner = specimenOf(element)) => `${owner}|${element.getAttribute('role') ?? element.tagName}|${valueOf(element)}`;
const isDisabled = (element: Element) => element.matches(':disabled, [aria-disabled=true], [data-disabled]');
const isHidden = (element: Element) => element.closest('[hidden], [data-state=closed][class*="data-[state=closed]:hidden"]') !== null;
const openLayers = () => [...document.querySelectorAll<HTMLElement>(layers)];
const layerControls = () => openLayers().flatMap((layer) => [...layer.querySelectorAll<HTMLElement>(controls)]);

async function closeLayers() {
    while (openLayers().length) {
        const open = openLayers().length;
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle();
        if (openLayers().length === open) break;
    }
}

async function submit(form: HTMLFormElement) {
    let typed = false;
    for (const input of form.querySelectorAll<HTMLInputElement>('input:not([type=checkbox]):not([type=hidden])')) {
        const entry = entries[input.name || input.id];
        if (entry === undefined || input.value === entry) continue;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, entry);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        typed ||= input.name === 'organization';
    }
    await settle(typed ? 500 : 0);
    form.requestSubmit();
    await settle(5);
}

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
    const exercised = new Set<string>();
    const disabled = new Set<string>();
    const hidden = new Set<string>();
    const sampled = new Set<string>();
    const missing = new Set<string>();
    const refusedForms: string[] = [];
    const silentForms: string[] = [];
    const signOuts: { control: string; sent: number }[] = [];

    const checkForm = async (form: HTMLFormElement, owner: string) => {
        const scope = () => (form.closest('[role=alertdialog], [data-specimen]') ?? form).textContent ?? '';
        const before = scope().split(blockedMessage).length;
        await submit(form);
        (scope().split(blockedMessage).length > before ? refusedForms : silentForms).push(owner);
    };

    const use = async (element: HTMLElement, key: string) => {
        if (exercised.has(key)) return false;
        if (isDisabled(element)) disabled.add(key);
        else if (isHidden(element)) hidden.add(key);
        else {
            exercised.add(key);
            const signOut = element.textContent === 'Sign out';
            const control = element.getAttribute('role') ?? element.tagName;
            const before = requests.length;
            press(element);
            await settle(signOut ? 50 : 0);
            if (signOut) signOuts.push({ control, sent: requests.length - before });
            return true;
        }
        return false;
    };

    const useLayer = async (trigger: HTMLElement, owner: string) => {
        for (const form of openLayers().flatMap((layer) => [...layer.querySelectorAll('form')])) await checkForm(form, owner);
        const all = [...new Set(layerControls().map((element) => keyOf(element, owner)))];
        const options = all.filter((key) => key.includes('|option|'));
        const rest = options.length > longList ? options.slice(3, -1) : [];
        for (const key of rest) if (!exercised.has(key)) sampled.add(key);
        for (const key of all.filter((entry) => !rest.includes(entry) && !exercised.has(entry))) {
            if (!openLayers().length && trigger.isConnected) {
                press(trigger);
                await settle();
            }
            const element = layerControls().find((candidate) => keyOf(candidate, owner) === key);
            if (element) await use(element, key);
            else missing.add(key);
        }
        await closeLayers();
    };

    for (const [id, , Section] of sections) {
        const root = createRoot(host);
        const content = () => (
            <div id={id} data-section={id}>
                <Section />
            </div>
        );
        root.render(
            <TooltipProvider>
                <Isolated context={context} content={content} />
            </TooltipProvider>
        );
        while (!host.querySelector(`#${id}`)) await settle();
        await settle(20);
        for (const form of host.querySelectorAll('form')) await checkForm(form, specimenOf(form));
        for (let pass = 0; pass < 3; pass++) {
            for (const element of host.querySelectorAll<HTMLElement>(controls)) {
                if (!element.isConnected || (pass < 2 && element.textContent?.startsWith('Hide '))) continue;
                const owner = specimenOf(element);
                if (!(await use(element, keyOf(element)))) continue;
                if (openLayers().length) await useLayer(element, owner);
            }
        }
        root.unmount();
    }
    await settle(600);
    for (const key of exercised) {
        disabled.delete(key);
        hidden.delete(key);
    }

    console.info(
        JSON.stringify({
            exercised: exercised.size,
            disabled: disabled.size,
            hidden: hidden.size,
            longListOptionsNotExercised: sampled.size,
            formsRefused: refusedForms.length,
            hiddenControls: [...hidden],
        })
    );
    for (const role of ['Admin', 'Viewer']) expect([...exercised]).toContain(`team/Members: admins and a viewer|option|${role}`);
    expect(exercised.size).toBeGreaterThan(500);
    expect([...missing]).toEqual([]);
    expect(silentForms).toEqual([]);
    expect(refusedForms.length).toBeGreaterThan(15);
    expect(signOuts).toHaveLength(2);
    expect(signOuts).toContainEqual({ control: 'menuitem', sent: 0 });
    expect(signOuts).toContainEqual({ control: 'BUTTON', sent: 0 });
    expect(invoked).toEqual([]);
    expect(requests).toEqual([]);
    expect(followed).toEqual([]);

    await authClient.signOut();
    expect(requests).toEqual([expect.stringContaining('/api/auth/sign-out')]);
}, 600_000);
