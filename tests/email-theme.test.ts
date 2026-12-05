import { expect, test } from 'bun:test';
import { renderLinkPage, renderReport, renderTest, renderUpgrade, renderVerification } from '../app/server/email-templates';

const origin = 'https://runners.example';
const day = 86_400_000;

const totals = {
    run: 4,
    succeeded: 3,
    failed: 1,
    failedAttempts: 1,
    canceled: 0,
    problems: 0,
    cost: 1,
    successRate: 0.75,
    reruns: 0,
    recovered: 0,
};

const job = { repoId: 1, runId: 2, repository: 'acme/widgets', workflow: 'CI', job: 'test', ref: 'main' };

const emails = () =>
    Promise.all([
        renderTest({ origin, url: `${origin}/email/verify?token=t` }),
        renderVerification({ origin, url: `${origin}/email/verify?token=t` }),
        renderUpgrade({ origin, release: { version: '2.0.0', url: origin }, unsubscribeUrl: `${origin}/email/unsubscribe?token=t` }),
        renderReport({
            origin,
            unsubscribeUrl: `${origin}/email/unsubscribe?token=t`,
            type: 'weekly',
            window: { previous: 0, from: 7 * day, to: 14 * day },
            timeZone: 'UTC',
            organization: 'acme',
            report: {
                current: totals,
                previous: totals,
                empty: false,
                failures: [{ ...job, count: 1 }],
                problems: [{ label: 'Runner lost', count: 1 }],
                slowest: [{ repository: 'acme/widgets', workflow: 'CI', seconds: 60, runs: 1, previousSeconds: null }],
                recovered: [job],
            },
        }),
    ]).then((rendered) => rendered.map(({ html }) => html));

const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
    const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};

const contrast = (one: string, other: string) => {
    const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
};

const dark = (html: string, name: string) => {
    const rule = new RegExp(`\\.${name} \\{([^}]*)\\}`).exec(html.slice(html.indexOf('@media (prefers-color-scheme: dark)')))![1];
    return {
        color: /(?:^|;)\s*color: (#[0-9a-f]{6})/.exec(rule)?.[1],
        background: /background-color: (#[0-9a-f]{6})/.exec(rule)?.[1],
    };
};

test('every email and link page declares both colour schemes, sits on one surface and stays readable in light and dark', async () => {
    const pages = [...(await emails()), await renderLinkPage({ origin, purpose: 'verify', done: false, link: { address: 'a@example.com' } })];

    for (const html of pages) {
        expect(html).toContain('<meta name="color-scheme" content="light dark"/>');
        expect(html).toContain('<meta name="supported-color-schemes" content="light dark"/>');
        expect(html).toContain(':root { color-scheme: light dark; supported-color-schemes: light dark; }');
        expect(html).toContain('@media (prefers-color-scheme: dark)');
        expect(html).not.toContain('#e8edf3;');

        const lightBackgrounds = [...html.matchAll(/<[a-z]+\s[^>]*>/g)]
            .map(([tag]) => ({ tag, color: /background-color:(#[0-9a-f]{6})/.exec(tag)?.[1] }))
            .filter(({ tag, color }) => color && luminance(color) > 0.5 && !tag.includes('class="button"'));
        expect(lightBackgrounds.length).toBeGreaterThan(0);
        expect(lightBackgrounds.filter(({ tag, color }) => color !== '#ffffff' || !tag.includes('class="surface"'))).toEqual([]);

        const surface = dark(html, 'surface').background!;
        for (const name of ['ink', 'muted', 'link', 'danger']) expect(contrast(dark(html, name).color!, surface)).toBeGreaterThan(4.5);
        const button = dark(html, 'button');
        expect(contrast(button.color!, button.background!)).toBeGreaterThan(4.5);
        expect(contrast(button.background!, surface)).toBeGreaterThan(3);
        expect(contrast('#ffffff', '#1b2738')).toBeGreaterThan(4.5);
    }
});
