import { expect, mock, spyOn, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://127.0.0.1/settings/team' });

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

const { createRoot } = await import('react-dom/client');
const { toast } = await import('sonner');
const { MemberSignIn } = await import('../app/components/dashboard/member-sign-in');
const { Fixtures } = await import('../app/components/playground/kit');
const { blockedMessage } = await import('../app/lib/playground/client');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { access, signIns } = await import('../app/lib/playground/settings');

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

test('a failed instant-apply toggle stays off and toasts the reason', async () => {
    const failure = spyOn(toast, 'error').mockImplementation((() => 1) as never);
    const success = spyOn(toast, 'success').mockImplementation((() => 1) as never);
    const host = document.body.appendChild(document.createElement('div'));
    createRoot(host).render(
        <TooltipProvider>
            <Fixtures answers={[[['app-access'], access.ok]]}>
                <MemberSignIn signIn={signIns.off} />
            </Fixtures>
        </TooltipProvider>
    );
    await settle();
    const toggle = host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(toggle.checked).toBe(false);
    toggle.click();
    await settle(100);
    expect(host.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);
    expect(failure).toHaveBeenCalledWith(blockedMessage);
    expect(success).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('Saved');
});
