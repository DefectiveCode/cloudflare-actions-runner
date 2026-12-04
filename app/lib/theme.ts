export const themes = [
    { value: 'current', label: 'Current', header: '#ffffff' },
    { value: 'ink', label: 'Ink', header: '#1d1b18' },
    { value: 'slate', label: 'Slate', header: '#f8fafc' },
    { value: 'terminal', label: 'Terminal', header: '#060708' },
] as const;

const themeKey = 'theme';

function apply(session: string | null, key: string, choices: readonly { value: string; header: string }[]) {
    const [owner, value] = (localStorage.getItem(key) ?? '').split(' ');
    const theme = choices.find((choice) => owner === session && choice.value === value) ?? choices[0];
    document.documentElement.dataset.theme = theme.value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.header);
    return theme.value;
}

export const applyTheme = (session: string | null) => apply(session, themeKey, themes);

export function chooseTheme(session: string, theme: string) {
    localStorage.setItem(themeKey, `${session} ${theme}`);
    return applyTheme(session);
}

export function clearTheme() {
    localStorage.removeItem(themeKey);
    applyTheme(null);
}

export const themeScript = (session: string) => `(${apply})(${JSON.stringify(session)}, ${JSON.stringify(themeKey)}, ${JSON.stringify(themes)})`;
