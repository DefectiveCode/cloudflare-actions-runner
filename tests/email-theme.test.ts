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

const declared = (style: string, property: string) => new RegExp(`(?:^|[;{])\\s*${property}:\\s*(#[0-9a-f]{6})`).exec(style)?.[1];

const elements = (html: string) =>
    [...html.matchAll(/<[a-z0-9]+\s[^>]*>/g)].map(([tag]) => {
        const style = / style="([^"]*)"/.exec(tag)?.[1] ?? '';
        return {
            name: / class="([^"]*)"/.exec(tag)?.[1],
            color: declared(style, 'color'),
            background: declared(style, 'background-color'),
        };
    });

const darkRules = (html: string) => {
    const sheet = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
        .map(([, css]) => css)
        .find((css) => css.includes('@media (prefers-color-scheme: dark)'))!;
    expect(sheet).toContain(':root { color-scheme: light dark; supported-color-schemes: light dark; }');
    return Object.fromEntries(
        [...sheet.slice(sheet.indexOf('@media')).matchAll(/\.([a-z]+) \{([^}]*)\}/g)].map(([, name, rule]) => [
            name,
            { color: declared(rule, 'color'), background: declared(rule, 'background-color') },
        ])
    );
};

test('every email and link page declares both colour schemes, sits on one surface and stays readable in light and dark', async () => {
    const linkPage = (purpose: 'verify' | 'unsubscribe') =>
        renderLinkPage({ origin, purpose, done: false, link: { address: 'a@example.com', type: 'weekly' } });
    const pages = [...(await emails()), await linkPage('verify'), await linkPage('unsubscribe')];

    for (const html of pages) {
        expect(html).toContain('<meta name="color-scheme" content="light dark"/>');
        expect(html).toContain('<meta name="supported-color-schemes" content="light dark"/>');

        const dark = darkRules(html);
        const tags = elements(html);
        const surfaces = tags.filter(({ name, background }) => name === 'surface' && background);
        expect([...new Set(surfaces.map(({ background }) => background))]).toEqual(['#ffffff']);
        expect(tags.filter(({ name, background }) => name !== 'surface' && name !== 'button' && background && luminance(background) > 0.5)).toEqual(
            []
        );

        const light = surfaces[0].background!;
        const night = dark.surface.background!;
        const written = tags.filter(({ name, color }) => color && name && name !== 'button' && name !== 'surface');
        expect(written.length).toBeGreaterThan(0);
        for (const { name, color } of written) {
            expect(contrast(color!, light)).toBeGreaterThan(4.5);
            expect(contrast(dark[name!.split(' ')[0]].color!, night)).toBeGreaterThan(4.5);
        }
        for (const button of tags.filter(({ name }) => name === 'button')) {
            expect(contrast(button.color!, button.background!)).toBeGreaterThan(4.5);
            expect(contrast(button.background!, light)).toBeGreaterThan(3);
        }
        expect(contrast(dark.button.color!, dark.button.background!)).toBeGreaterThan(4.5);
        expect(contrast(dark.button.background!, night)).toBeGreaterThan(3);

        const band = tags.find(
            ({ background }) => background && luminance(background) < 0.5 && background !== tags.find(({ name }) => name === 'button')?.background
        )!;
        for (const { color } of tags.filter(({ name, color }) => !name && color === '#ffffff')) {
            expect(contrast(color!, band.background!)).toBeGreaterThan(4.5);
        }
    }
});
