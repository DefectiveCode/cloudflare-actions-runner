import { useEffect, useState, type ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { applyTheme, themeKey, themes } from '~/lib/theme';

export function ThemeSwitcher(): ReactNode {
    const [theme, setTheme] = useState<string>(themes[0].value);
    useEffect(() => {
        setTheme(document.documentElement.dataset.theme ?? themes[0].value);
    }, []);
    function choose(next: string): void {
        localStorage.setItem(themeKey, next);
        applyTheme(next, themes);
        setTheme(next);
    }
    return (
        <div className="bg-card shadow-float fixed right-3 bottom-3 z-40 flex items-center gap-2 rounded-lg border p-1 ps-3 text-xs">
            <span aria-hidden="true" className="text-muted-foreground font-semibold">
                Theme
            </span>
            <Select value={theme} onValueChange={choose}>
                <SelectTrigger size="sm" aria-label="Theme" className="min-w-28">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {themes.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
