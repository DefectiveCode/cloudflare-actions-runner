export const themes = [
    { value: 'current', label: 'Current', header: '#ffffff' },
    { value: 'ink', label: 'Ink', header: '#1d1b18' },
    { value: 'slate', label: 'Slate', header: '#f8fafc' },
    { value: 'terminal', label: 'Terminal', header: '#060708' },
] as const;

export const themeKey = 'theme';

export function applyTheme(value: string | null, choices: readonly { value: string; header: string }[]) {
    const theme = choices.find((choice) => choice.value === value) ?? choices[0];
    document.documentElement.dataset.theme = theme.value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.header);
}

export const themeScript = `(${applyTheme})(localStorage.getItem(${JSON.stringify(themeKey)}), ${JSON.stringify(themes)})`;
