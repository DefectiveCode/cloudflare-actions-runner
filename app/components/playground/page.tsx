import { useEffect, type ReactNode } from 'react';
import { sections } from '~/components/playground/sections';

export function Sections(): ReactNode {
    useEffect(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), []);
    return (
        <div className="min-w-0 space-y-12">
            {sections.map(([id, title, Section]) => (
                <section key={id} id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-16 space-y-5 md:scroll-mt-4">
                    <h2 id={`${id}-title`} className="section-title border-b pb-2">
                        {title}
                    </h2>
                    <Section />
                </section>
            ))}
        </div>
    );
}
