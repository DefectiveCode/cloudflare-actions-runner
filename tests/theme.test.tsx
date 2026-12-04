import { afterAll, beforeAll, expect, test } from 'bun:test';
import { applyTheme, chooseTheme, clearTheme, themeScript } from '../app/lib/theme';

const originals = { document: globalThis.document, localStorage: globalThis.localStorage };
const stored = new Map<string, string>();
const root = { dataset: {} as Record<string, string> };
let color = '';

beforeAll(() => {
    Object.assign(globalThis, {
        document: { documentElement: root, querySelector: () => ({ setAttribute: (_: string, value: string) => (color = value) }) },
        localStorage: {
            getItem: (key: string) => stored.get(key) ?? null,
            setItem: (key: string, value: string) => stored.set(key, value),
            removeItem: (key: string) => stored.delete(key),
        },
    });
});

afterAll(() => Object.assign(globalThis, originals));

test('a chosen theme applies only to the session that chose it', () => {
    chooseTheme('admin-session', 'terminal');
    expect([root.dataset.theme, color]).toEqual(['terminal', '#060708']);
    expect(applyTheme('other-session')).toBe('current');
    expect([root.dataset.theme, color]).toEqual(['current', '#ffffff']);
    new Function(themeScript('admin-session'))();
    expect(root.dataset.theme).toBe('terminal');
});

test('signing out forgets the theme and returns to the default', () => {
    chooseTheme('admin-session', 'ink');
    clearTheme();
    expect([stored.size, root.dataset.theme, color]).toEqual([0, 'current', '#ffffff']);
    expect(applyTheme('admin-session')).toBe('current');
});
