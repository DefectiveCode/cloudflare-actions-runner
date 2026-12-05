import { useEffect, useRef, type ReactNode } from 'react';
import { sections } from '~/components/playground/sections';

const settleMs = 3000;
const takesOver = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

function useDeepLink() {
    const content = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const target = document.getElementById(location.hash.slice(1));
        if (!target) return;
        const follow = new ResizeObserver(() => target.scrollIntoView());
        const stop = () => follow.disconnect();
        follow.observe(content.current!);
        const timer = window.setTimeout(stop, settleMs);
        for (const type of takesOver) window.addEventListener(type, stop, { once: true });
        return () => {
            stop();
            window.clearTimeout(timer);
            for (const type of takesOver) window.removeEventListener(type, stop);
        };
    }, []);
    return content;
}

export function Sections(): ReactNode {
    const content = useDeepLink();
    return (
        <div ref={content} className="min-w-0 space-y-12">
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
