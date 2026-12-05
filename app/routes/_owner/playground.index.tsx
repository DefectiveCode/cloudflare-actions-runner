import { useState, type ReactNode } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { z } from 'zod';
import { Segmented } from '~/components/app/segmented';
import { sections } from '~/components/playground/sections';

const widths = [
    ['fit', 'Fit'],
    ['390', '390'],
    ['768', '768'],
    ['1440', '1440'],
] as const;

type Width = (typeof widths)[number][0];

const searchSchema = z.object({
    width: z
        .union([z.literal(390), z.literal(768), z.literal(1440)])
        .optional()
        .catch(undefined),
    frame: z.boolean().optional().catch(undefined),
});

export const Route = createFileRoute('/_owner/playground/')({ validateSearch: searchSchema, component: Playground });

function Sections(): ReactNode {
    return sections.map(([id, title, Section]) => (
        <section key={id} id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-16 space-y-5 md:scroll-mt-4">
            <h2 id={`${id}-title`} className="section-title border-b pb-2">
                {title}
            </h2>
            <Section />
        </section>
    ));
}

function Playground(): ReactNode {
    const { width, frame } = Route.useSearch();
    const navigate = Route.useNavigate();
    const [anchor, setAnchor] = useState('');
    if (frame) {
        return (
            <main className="frame min-w-0 space-y-12 py-6">
                <Sections />
            </main>
        );
    }
    return (
        <div className="grid w-full grid-cols-[minmax(0,1fr)] gap-4 p-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6 md:p-6">
            <nav
                aria-label="Components"
                className="bg-background sticky top-0 z-30 flex min-w-0 gap-1 overflow-x-auto py-2 text-sm md:top-4 md:max-h-[calc(100dvh-2rem)] md:flex-col md:self-start md:py-0"
            >
                {sections.map(([id, title]) => (
                    <a
                        key={id}
                        href={`#${id}`}
                        className="hover:bg-muted shrink-0 rounded px-2 py-1.5 whitespace-nowrap"
                        onClick={(event) => {
                            if (!width) return;
                            event.preventDefault();
                            setAnchor(id);
                        }}
                    >
                        {title}
                    </a>
                ))}
            </nav>
            <main className="min-w-0 space-y-12">
                <header className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <p className="eyebrow">Playground</p>
                        <h1 className="page-title">Components</h1>
                        <p className="text-muted-foreground mt-1 text-sm">
                            Real components on fixture data. Nothing here reads or changes your installation.{' '}
                            <Link to="/" className="underline underline-offset-4">
                                Dashboard
                            </Link>
                        </p>
                    </div>
                    <Segmented
                        label="Preview width"
                        value={width ? (`${width}` as Width) : 'fit'}
                        options={widths}
                        onChange={(next) =>
                            void navigate({ search: { width: next === 'fit' ? undefined : (Number(next) as 390 | 768 | 1440) }, replace: true })
                        }
                    />
                </header>
                {width ? (
                    <div className="overflow-x-auto">
                        <iframe
                            key={width}
                            title={`Components at ${width}px`}
                            src={`/playground?frame=true#${anchor}`}
                            width={width}
                            className="bg-background ring-border mx-auto block h-[calc(100dvh-10rem)] max-w-none ring-1"
                        />
                    </div>
                ) : (
                    <Sections />
                )}
            </main>
        </div>
    );
}
