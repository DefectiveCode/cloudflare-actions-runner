import { expect, mock, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';

let admin = true;

mock.module('cloudflare:workers', () => ({ env: {}, DurableObject: class {}, WorkerEntrypoint: class {}, RpcTarget: class {} }));
mock.module('~/lib/member', () => ({ useMember: () => undefined, useIsAdmin: () => admin }));

const { SystemHealth } = await import('../app/components/dashboard/system-health');
const { HealthStrip } = await import('../app/components/dashboard/health-strip');
const { Fixtures } = await import('../app/components/playground/kit');
const { TooltipProvider } = await import('../app/components/ui/tooltip');
const { health, installation, spending, updates, versions } = await import('../app/lib/playground/activity');
const { job, problemRecords } = await import('../app/lib/playground/jobs');
const { iso } = await import('../app/lib/playground/names');
const { snapshot } = await import('../app/lib/playground/run');
const { releaseLimits } = await import('../app/lib/limits');
const { access, emailDone, emailSettings, sendFailures } = await import('../app/lib/playground/settings');

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

type Answers = { access?: unknown; failures?: unknown; email?: unknown; system?: unknown };

const quiet = { failedDeliveries: 0, lastEmailSentAt: iso(3 * 86_400) };

const render = (changes: Parameters<typeof snapshot>[0] = {}, answers: Answers = {}) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <Fixtures
                    answers={[
                        [['app-access'], 'access' in answers ? answers.access : access.ok],
                        [['email-failures'], 'failures' in answers ? answers.failures : []],
                        [['email-settings'], 'email' in answers ? answers.email : emailDone],
                        [['system-health'], 'system' in answers ? answers.system : quiet],
                    ]}
                >
                    <SystemHealth snapshot={snapshot({ health: health.verified, launches: [], ...changes })} />
                </Fixtures>
            </TooltipProvider>
        </RouterContextProvider>
    );

const row = (markup: string, title: string) => {
    const start = markup.indexOf(`<h3 class="text-sm font-semibold">${title}</h3>`);
    const from = markup.lastIndexOf('<li data-level="', start);
    return markup.slice(from, markup.indexOf('</li>', start));
};

const queued = (age: number) =>
    job({ status: 'queued', conclusion: null, startedAt: null, completedAt: null, runnerId: null, runnerName: null, createdAt: iso(age) });

test('what is out of date comes first, then what is broken, then status, and the repositories come last', () => {
    const markup = render(
        {
            installation: installation({ update: updates[0], runnerSupport: versions[5][1].runnerSupport }),
        },
        { access: access.appWithoutActionsWrite, failures: sendFailures, system: { ...quiet, failedDeliveries: 2 } }
    );
    const order = [
        'Update available',
        'Runner version is out of date',
        'GitHub App permissions',
        'Webhook deliveries failed',
        'Email problems',
        '<h2>Status</h2>',
        'GitHub App access',
    ].map((text) => markup.indexOf(text));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(markup).not.toContain('Everything is up to date and working');
});

const named = (count: number) => Array.from({ length: count }, (_, index) => `acme/repo-${index + 1}`);

test('the button follows the whole list, and the id it controls resolves while the rest is folded away', () => {
    const many = render({ installation: installation({ repositories: named(8) }) });
    expect(many.indexOf('acme/repo-8')).toBeGreaterThan(-1);
    expect(many.indexOf('acme/repo-8')).toBeLessThan(many.indexOf('Show 3 more'));
    const controls = many.match(/aria-controls="([^"]+)"/)![1];
    expect(many).toMatch(new RegExp(`data-state="closed" id="${controls}" data-slot="collapsible-content" class="data-\\[state=closed\\]:hidden"`));
    const few = render({ installation: installation({ repositories: named(5) }) });
    expect(few).not.toContain('aria-controls');
    expect(few).not.toContain('data-slot="collapsible-content"');
});

test('the first five repositories are always listed, and the rest sit behind a button that counts them', () => {
    const few = render({ installation: installation({ repositories: named(5) }) });
    for (const repository of named(5)) expect(few).toContain(repository);
    expect(few).not.toContain('Show ');
    const many = render({ installation: installation({ repositories: named(8) }) });
    expect(many).toContain('acme/repo-5');
    expect(many).toContain('Show 3 more');
    expect(many).toContain('data-state="closed"');
});

test('when nothing is out of date or broken, the attention cards collapse into one line', () => {
    const markup = render();
    expect(markup).toContain('Everything is up to date and working');
    expect(markup.slice(0, markup.indexOf('Everything is up to date and working'))).toContain('<svg');
    for (const text of ['Update available', 'Runner version is out of date', 'Webhook deliveries failed', 'Email problems'])
        expect(markup).not.toContain(text);
    expect(markup).toContain('<h2>Status</h2>');
});

test('the line needs every check to have succeeded, so a pending or failed check, or one that is unverified, never reads as all good', () => {
    const good = 'Everything is up to date and working';
    for (const answers of [{ access: undefined }, { failures: undefined }, { email: undefined }, { system: undefined }]) {
        expect(render({}, answers)).not.toContain(good);
    }
    for (const answers of [{ access: new Error('x') }, { failures: new Error('x') }, { email: new Error('x') }, { system: new Error('x') }]) {
        expect(render({}, answers)).not.toContain(good);
    }
});

test('the line never shows beside a row that is not ok, and agrees with the rows the page renders', () => {
    const good = 'Everything is up to date and working';
    expect(render({ spending: spending(26) })).not.toContain(good);
    expect(render({ spending: spending(20) })).not.toContain(good);
    expect(render({ health: health.connected })).not.toContain(good);
    expect(render({ installation: installation({ runnerSupport: null }) })).not.toContain(good);
    expect(render({ launches: problemRecords().launches })).not.toContain(good);
    expect(render({}, { email: emailSettings() })).toContain(good);
    const warned = render({ spending: spending(20) });
    expect(warned).toContain('data-level="warning"');
    expect(warned).not.toContain('Update available');
});

test('email is its own row: not configured, configured with its last send, or with problems', () => {
    expect(row(render({}, { email: emailSettings() }), 'Email')).toContain('Not configured');
    const configured = row(render(), 'Email');
    expect(configured).toContain('Configured');
    expect(configured).toContain('Sending from runners.example.com');
    expect(configured).toContain('3 days ago');
    expect(row(render({}, { system: { ...quiet, lastEmailSentAt: null } }), 'Email')).toContain('nothing sent yet');
    expect(configured).toContain('href="/settings/installation"');
    const failing = row(render({}, { failures: sendFailures }), 'Email');
    expect(failing).toContain('data-level="warning"');
    expect(failing).toContain('3 email problems');
});

test('the webhook, runner problem, spending and capacity rows each show their ok, warning and error states', () => {
    const level = (markup: string, title: string) => row(markup, title).match(/data-level="(\w+)"/)![1];
    const ok = render();
    expect(['Webhook delivery', 'Runner problems in the last 24 hours', 'Spending cap', 'Capacity'].map((title) => level(ok, title))).toEqual([
        'ok',
        'ok',
        'ok',
        'ok',
    ]);
    expect(level(render({}, { system: { ...quiet, failedDeliveries: 1 } }), 'Webhook delivery')).toBe('warning');
    const problems = render({ launches: problemRecords().launches });
    expect(level(problems, 'Runner problems in the last 24 hours')).toBe('warning');
    expect(row(problems, 'Runner problems in the last 24 hours')).toContain('href="/"');
    expect(level(render({ spending: spending(20) }), 'Spending cap')).toBe('warning');
    const held = row(render({ spending: spending(26) }), 'Spending cap');
    expect(held).toContain('data-level="error"');
    expect(held).toContain('New runners are held');
    const crowded = render({
        limits: { ...releaseLimits, concurrent: 1 },
        liveRunners: [{ launchId: 'a', label: 'cloudflare=1/runner=basic', state: 'running' }],
        jobs: [queued(1800)],
    });
    expect(level(crowded, 'Capacity')).toBe('warning');
    expect(row(crowded, 'Capacity')).toContain('1 job waiting for a slot');
});

test('admins can open System health from the strip, and viewers see the same strip without a link', () => {
    const strip = () =>
        renderToStaticMarkup(
            <RouterContextProvider router={router}>
                <TooltipProvider>
                    <HealthStrip health={health.verified} installation={installation()} snapshotAt={iso()} />
                </TooltipProvider>
            </RouterContextProvider>
        );
    admin = true;
    expect(strip()).toContain('href="/settings/health"');
    admin = false;
    const viewer = strip();
    expect(viewer).not.toContain('href="/settings/health"');
    expect(viewer).toContain('Verified');
    admin = true;
});

test('the strip’s link labels use plain text', () => {
    const strip = renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <HealthStrip health={health.verified} installation={installation()} snapshotAt={iso()} />
            </TooltipProvider>
        </RouterContextProvider>
    );
    expect(strip).not.toContain('[object Object]');
    expect(strip).toContain('aria-label="Last GitHub event: 2 minutes ago, open system health"');
});

test('the last send reads Checking while System health is pending, and nothing sent yet only when it succeeded empty', () => {
    const send = (system: unknown) => row(render({}, { system }), 'Email');
    expect(send(undefined)).toContain('Last successful send: Checking…');
    expect(send(undefined)).not.toContain('nothing sent yet');
    expect(send({ ...quiet, lastEmailSentAt: null })).toContain('nothing sent yet');
    expect(send(quiet)).toContain('3 days ago');
});
