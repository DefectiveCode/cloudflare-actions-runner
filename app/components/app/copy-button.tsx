import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { cn } from '~/lib/utils';

const feedbackMs = 2000;

export function CopyButton({
    value,
    className,
    variant,
}: {
    value: string;
    className?: string;
    variant: ComponentProps<typeof Button>['variant'];
}): ReactNode {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), feedbackMs);
        return () => window.clearTimeout(timer);
    }, [copied]);
    return (
        <Button
            type="button"
            variant={variant}
            className={cn('min-h-11 min-w-24', className)}
            onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}
        >
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </Button>
    );
}
