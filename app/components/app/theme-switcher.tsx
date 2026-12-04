import { useLayoutEffect, useState, type ReactNode } from 'react';
import { ScriptOnce } from '@tanstack/react-router';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { applyTheme, chooseTheme, themes, themeScript } from '~/lib/theme';

export function ThemeSwitcher({ session }: { session: string }): ReactNode {
    const [theme, setTheme] = useState<string>(themes[0].value);
    useLayoutEffect(() => {
        setTheme(applyTheme(session));
        return () => void applyTheme(null);
    }, [session]);
    return (
        <>
            <ScriptOnce>{themeScript(session)}</ScriptOnce>
            <div className="bg-card shadow-float fixed right-3 bottom-3 z-40 flex items-center gap-2 rounded-lg border p-1 ps-3 text-xs">
                <span aria-hidden="true" className="text-muted-foreground font-semibold">
                    Theme
                </span>
                <Select value={theme} onValueChange={(next) => setTheme(chooseTheme(session, next))}>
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
        </>
    );
}
