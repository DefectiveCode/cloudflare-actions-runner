import { useCallback, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

export function useTapToggle() {
    const [open, setOpen] = useState(false);
    const tap = useRef({ touch: false, wasOpen: false });
    return {
        open,
        setOpen,
        triggerProps: {
            onPointerDown: (event: PointerEvent<HTMLElement>) => {
                tap.current = { touch: event.pointerType === 'touch', wasOpen: open };
            },
            onClick: (event: MouseEvent<HTMLElement>) => {
                event.preventDefault();
                if (tap.current.touch) setOpen(!tap.current.wasOpen);
                tap.current.touch = false;
            },
        },
    };
}

type HelpProps = { field: string; icon?: string; className?: string; children: ReactNode };

export function Help({ field, icon = 'circle-info', className, children }: HelpProps): ReactNode {
    const tap = useTapToggle();
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`About ${field}`} className={className} {...tap.triggerProps}>
                    <Icon name={icon} size={12} />
                </Button>
            </TooltipTrigger>
            <TooltipContent className="w-64 max-w-[calc(100vw-2rem)] px-3 py-2 text-xs font-normal" onMouseDown={(event) => event.preventDefault()}>
                {children}
            </TooltipContent>
        </Tooltip>
    );
}

export function Truncated({ value, display = value, className }: { value: string; display?: string; className?: string }): ReactNode {
    const tap = useTapToggle();
    const [clipped, setClipped] = useState(false);
    const measure = useCallback((node: HTMLSpanElement) => {
        const observer = new ResizeObserver(() => setClipped(node.scrollWidth > node.clientWidth));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const text = (
        <span ref={measure} className="block truncate">
            {display}
        </span>
    );
    if (!clipped && display === value) {
        return <div className={cn('min-w-0', className)}>{text}</div>;
    }
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    aria-label={`Show full value: ${value}`}
                    className={cn(
                        'block w-full min-w-0 cursor-pointer rounded-sm text-left underline decoration-dotted underline-offset-4',
                        className
                    )}
                    {...tap.triggerProps}
                >
                    {text}
                </button>
            </TooltipTrigger>
            <TooltipContent className="w-auto max-w-[min(24rem,calc(100vw-2rem))] px-3 py-2 font-mono text-xs wrap-anywhere">{value}</TooltipContent>
        </Tooltip>
    );
}

export function LinkValue({ value, display, href, className }: { value: string; display?: string; href: string; className?: string }): ReactNode {
    return (
        <div className="flex min-w-0 items-center gap-1">
            <Truncated value={value} display={display} className={cn('w-auto', className)} />
            <Button asChild variant="ghost" size="icon-xs">
                <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${value} on GitHub`}>
                    <Icon name="arrow-up-right-from-square" size={11} />
                </a>
            </Button>
        </div>
    );
}

export function Field({ label, help, className, children }: { label: string; help: ReactNode; className?: string; children: ReactNode }): ReactNode {
    return (
        <div className={cn('min-w-0', className)}>
            <dt className="text-muted-foreground flex items-center gap-1 text-xs">
                {label}
                <Help field={label}>{help}</Help>
            </dt>
            <dd className="mt-1 text-sm font-medium">{children}</dd>
        </div>
    );
}
