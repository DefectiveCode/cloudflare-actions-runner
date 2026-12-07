import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { StatusDot } from '~/components/dashboard/status-dot';
import { Icon, type IconName } from '~/components/ui/icon';
import { displayState, stateLabels, type DisplayState } from '~/lib/graph';

type Subject = { status: string; conclusion: string | null };

export const stateLabel = (subject: Subject) => stateLabels[displayState(subject)];

const icons: Partial<Record<DisplayState, [IconName, string]>> = {
    succeeded: ['check', 'text-success'],
    failed: ['xmark', 'text-destructive'],
    canceled: ['ban', 'text-muted-foreground'],
    skipped: ['forward-step', 'text-muted-foreground'],
    not_run: ['minus', 'text-muted-foreground'],
};

const dots: Partial<Record<DisplayState, string>> = {
    queued: 'bg-muted-foreground/40',
    starting: 'bg-(--chart-warning)',
    running: 'bg-success',
};

export function StateGlyph({ state, still = false }: { state: DisplayState; still?: boolean }): ReactNode {
    const icon = icons[state];
    if (icon) return <Icon name={icon[0]} size={12} className={icon[1]} />;
    const dot = dots[state];
    if (dot) return <StatusDot className={dot} ping={!still && state !== 'queued'} />;
    return <span aria-hidden="true" className="border-muted-foreground size-2.5 rounded-full border border-dashed" />;
}

export function GraphStatus(subject: Subject): ReactNode {
    const state = displayState(subject);
    return (
        <span className="relative flex size-3.5 shrink-0 items-center justify-center">
            <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                    key={state}
                    className="flex"
                    initial={{ opacity: 0, scale: 0.4 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.4 }}
                >
                    <StateGlyph state={state} />
                </motion.span>
            </AnimatePresence>
        </span>
    );
}
