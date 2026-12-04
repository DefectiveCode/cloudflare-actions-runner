import { expect, test } from 'bun:test';

const sources = await Promise.all([...new Bun.Glob('app/**/*.{ts,tsx,css}').scanSync('.')].map((file) => Bun.file(file).text()));

test('there is one palette and no dark mode utilities to follow the operating system', () => {
    const app = sources.join('\n');
    expect(app.match(/data-theme|[\s"'`]dark:/g)).toBeNull();
    expect(app.match(/^:root \{$/gm)).toHaveLength(1);
});
