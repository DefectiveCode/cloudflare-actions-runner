import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import Anser from 'anser';
import { PermissionProblem } from '~/components/dashboard/permission-fix';
import { LogSkeleton } from '~/components/dashboard/skeletons';
import { Button } from '~/components/ui/button';
import { useDates } from '~/lib/dates';
import { failingGroup, parseLog, type LogEntry, type LogLine } from '~/lib/log';
import { jobLogQuery } from '~/lib/run-graph';
import { cn } from '~/lib/utils';

const levels = { command: 'text-sky-300', error: 'bg-red-500/20 text-red-200', warning: 'bg-amber-500/20 text-amber-200' };

function colored(entries: readonly LogEntry[], clock: (value: string) => string) {
    const anser = new Anser();
    const spans = (text: string) =>
        anser.ansiToJson(text, { json: true, remove_empty: true }).map(({ content, fg, bg, decorations }, index) => (
            <span
                key={index}
                className={cn(decorations.includes('bold') && 'font-bold', decorations.includes('underline') && 'underline')}
                style={{
                    color: fg ? (bg ? `rgb(${fg})` : `color-mix(in srgb, rgb(${fg}) 55%, white)`) : undefined,
                    backgroundColor: bg ? `rgb(${bg})` : undefined,
                }}
            >
                {content}
            </span>
        ));
    const line = ({ time, text, level }: LogLine, key: number) => (
        <div key={key} data-error={level === 'error' || undefined} className={cn('flex gap-3 px-3', level && levels[level])}>
            <time dateTime={time || undefined} className="shrink-0 text-white/50 select-none">
                {time && clock(time)}
            </time>
            <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">{spans(text)}</span>
        </div>
    );
    const failing = failingGroup(entries);
    return (failed: boolean) =>
        entries.map((entry, index) =>
            'lines' in entry ? (
                <details key={index} open={(failed && entry === failing) || undefined}>
                    <summary className="cursor-pointer px-3 font-bold hover:bg-white/10">{spans(entry.title)}</summary>
                    <div className="border-s border-white/15 ps-2">{entry.lines.map(line)}</div>
                </details>
            ) : (
                line(entry, index)
            )
        );
}

export default function JobLog({ repoId, jobId, failed }: { repoId: number; jobId: number; failed: boolean }): ReactNode {
    const { data, error, refetch, isFetching } = useQuery(jobLogQuery(repoId, jobId));
    const { time } = useDates();
    const content = useMemo(() => (data === undefined ? null : colored(parseLog(data), time)(failed)), [data, failed, time]);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const target = failed && box.current?.querySelector<HTMLElement>('[data-error]');
        if (target) box.current!.scrollTop = target.offsetTop - box.current!.clientHeight / 2;
    }, [content, failed]);
    if (content === null) {
        if (isFetching || !error) return <LogSkeleton />;
        return (
            <div className="space-y-3">
                <div role="status" className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
                    {error.message}
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                        Try again
                    </Button>
                </div>
                <PermissionProblem only={['actions']} />
            </div>
        );
    }
    return (
        <div
            ref={box}
            role="log"
            aria-live="off"
            aria-label="Job log"
            tabIndex={0}
            className="bg-night shadow-float relative max-h-[min(70dvh,32rem)] overflow-auto rounded-lg py-2 font-mono text-xs leading-5 text-white/90"
        >
            {content}
        </div>
    );
}
