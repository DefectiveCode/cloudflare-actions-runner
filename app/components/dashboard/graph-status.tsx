import type { ReactNode } from 'react';
import { upperFirst } from 'es-toolkit';
import { AnimatePresence, motion } from 'motion/react';
import { StatusDot } from '~/components/dashboard/status-dot';
import { Icon } from '~/components/ui/icon';
import { conclusions } from '~/lib/activity';
import { outcome } from '~/lib/jobs';

type State = { status: string; conclusion: string | null };

export const stateLabel = (state: State) => upperFirst(outcome(state));

function glyph({ status, conclusion }: State): ReactNode {
    if (status === 'in_progress') return <StatusDot className="bg-success" ping />;
    if (conclusion === 'skipped' || status === 'not_run') return <Icon name="minus" size={12} className="text-muted-foreground" />;
    if (!conclusion) return <StatusDot className={status === 'queued' ? 'bg-(--chart-warning)' : 'bg-muted-foreground/40'} />;
    if (conclusions[conclusion] === 'Succeeded') return <Icon name="check" size={12} className="text-success" />;
    return <Icon name="xmark" size={12} className={conclusions[conclusion] === 'Job failed' ? 'text-destructive' : 'text-muted-foreground'} />;
}

export function GraphStatus(state: State): ReactNode {
    return (
        <span className="relative flex size-3.5 shrink-0 items-center justify-center">
            <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                    key={state.conclusion ?? state.status}
                    className="flex"
                    initial={{ opacity: 0, scale: 0.4 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.4 }}
                >
                    {glyph(state)}
                </motion.span>
            </AnimatePresence>
        </span>
    );
}
