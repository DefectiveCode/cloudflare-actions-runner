import { useCallback, useState, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { cn } from '~/lib/utils';

export function Help({ field, children }: { field: string; children: ReactNode }): ReactNode {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`About ${field}`}>
                    <Icon name="circle-info" size={12} />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 max-w-[calc(100vw-2rem)] px-3 py-2 text-xs font-normal">{children}</PopoverContent>
        </Popover>
    );
}

export function Truncated({ value, display = value, className }: { value: string; display?: string; className?: string }): ReactNode {
    const [clipped, setClipped] = useState(false);
    const measure = useCallback((node: HTMLSpanElement) => {
        const observer = new ResizeObserver(() => setClipped(node.scrollWidth > node.clientWidth));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const text = (
        <span ref={measure} title={value} className="block truncate">
            {display}
        </span>
    );
    if (!clipped && display === value) {
        return <div className={cn('min-w-0', className)}>{text}</div>;
    }
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={`Show full value: ${value}`}
                    className={cn(
                        'block w-full min-w-0 cursor-pointer rounded-sm text-left underline decoration-dotted underline-offset-4',
                        className
                    )}
                >
                    {text}
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto max-w-[min(24rem,calc(100vw-2rem))] px-3 py-2 font-mono text-xs wrap-anywhere">{value}</PopoverContent>
        </Popover>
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
