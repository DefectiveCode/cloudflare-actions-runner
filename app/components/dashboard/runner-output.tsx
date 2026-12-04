import type { ReactNode } from 'react';
import { logBox } from '~/components/dashboard/skeletons';
import type { RunnerOutput } from '~/lib/runner-log';
import { cn } from '~/lib/utils';

export function RunnerOutputView({ log, exit }: RunnerOutput): ReactNode {
    return (
        <div className="space-y-3 text-sm">
            {exit && <p className="wrap-anywhere">{exit}</p>}
            {log ? (
                <pre
                    tabIndex={0}
                    aria-label="Runner output"
                    className={cn(
                        'bg-night overflow-auto px-3 py-2 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap text-white/90',
                        logBox
                    )}
                >
                    {log}
                </pre>
            ) : (
                <p className="text-muted-foreground">
                    No output was kept. A container that never started, or that stopped before its first report, leaves none.
                </p>
            )}
        </div>
    );
}
