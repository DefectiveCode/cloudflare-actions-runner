import { useEffect, useState, type ReactNode } from 'react';
import { Segmented } from '~/components/app/segmented';
import { Skeleton } from '~/components/ui/skeleton';
import { Specimen } from '~/components/playground/kit';
import { playgroundEmails } from '~/lib/playground/emails';

const themes = [
    ['light', 'Light'],
    ['dark', 'Dark'],
] as const;

type Theme = (typeof themes)[number][0];

const forced = { light: '@media not all', dark: '@media all' };

export const themed = (html: string, theme: Theme) => html.replaceAll('@media (prefers-color-scheme: dark)', forced[theme]);

export function EmailsSection(): ReactNode {
    const [theme, setTheme] = useState<Theme>('light');
    const [emails, setEmails] = useState<Awaited<ReturnType<typeof playgroundEmails>>>();
    const [error, setError] = useState<string>();
    useEffect(() => {
        void playgroundEmails(location.origin).then(setEmails, (reason: Error) => setError(reason.message));
    }, []);
    return (
        <>
            <Segmented label="Email theme" value={theme} options={themes} onChange={setTheme} className="w-fit" />
            {error && (
                <p role="alert" className="text-destructive text-sm">
                    {error}
                </p>
            )}
            {!emails && !error && <Skeleton className="h-96 w-full rounded-xl" />}
            <div className="grid gap-5 xl:grid-cols-2">
                {emails?.map(({ title, subject, html }) => (
                    <Specimen key={title} title={title} note={`Subject: ${subject}`}>
                        <iframe title={title} sandbox="" srcDoc={themed(html, theme)} className="h-[36rem] w-full rounded-xl border bg-white" />
                    </Specimen>
                ))}
            </div>
        </>
    );
}
