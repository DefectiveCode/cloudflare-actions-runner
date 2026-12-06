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

type Answers = { access?: unknown; failures?: unknown; email?: unknown };

const render = (changes: Parameters<typeof snapshot>[0] = {}, answers: Answers = {}) =>
    renderToStaticMarkup(
        <RouterContextProvider router={router}>
            <TooltipProvider>
                <Fixtures
                    answers={[
                        [['app-access'], 'access' in answers ? answers.access : access.ok],
                        [['email-failures'], 'failures' in answers ? answers.failures : []],
                        [['email-settings'], 'email' in answers ? answers.email : emailDone],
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

test('what is out of date comes first, then what is broken, then status, and the repositories come last and start collapsed', () => {
    const markup = render(
        {
            installation: installation({ update: updates[0], runnerSupport: versions[5][1].runnerSupport }),
            health: { ...health.verified, failedDeliveries: 2 },
        },
        { access: access.appWithoutActionsWrite, failures: sendFailures }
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
    expect(markup).toContain('data-state="closed"');
    expect(markup).not.toContain('Everything is up to date and working');
});

test('when nothing is out of date or broken, the attention cards collapse into one line', () => {
    const markup = render();
    expect(markup).toContain('Everything is up to date and working');
    for (const text of ['Update available', 'Runner version is out of date', 'Webhook deliveries failed', 'Email problems'])
        expect(markup).not.toContain(text);
    expect(markup).toContain('<h2>Status</h2>');
});

test('the line is not claimed while the permission or email-problem checks have not answered', () => {
    expect(render({}, { access: undefined })).not.toContain('Everything is up to date and working');
    expect(render({}, { failures: undefined })).not.toContain('Everything is up to date and working');
});

test('email is its own row: not configured, configured with its last send, or with problems', () => {
    expect(row(render({}, { email: emailSettings() }), 'Email')).toContain('Not configured');
    const configured = row(render(), 'Email');
    expect(configured).toContain('Configured');
    expect(configured).toContain('Sending from runners.example.com');
    expect(configured).toContain('3 days ago');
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
    expect(level(render({ health: { ...health.verified, failedDeliveries: 1 } }), 'Webhook delivery')).toBe('warning');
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
