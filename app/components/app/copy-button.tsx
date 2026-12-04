import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { cn } from '~/lib/utils';

const feedbackMs = 2000;

const feedback = {
    idle: { icon: 'copy', label: 'Copy' },
    copied: { icon: 'check', label: 'Copied' },
    failed: { icon: 'xmark', label: 'Couldn’t copy' },
} as const;

export function CopyButton({
    value,
    className,
    variant,
}: {
    value: string;
    className?: string;
    variant: ComponentProps<typeof Button>['variant'];
}): ReactNode {
    const [attempt, setAttempt] = useState<{ state: 'copied' | 'failed' }>();
    useEffect(() => {
        if (!attempt) return;
        const timer = window.setTimeout(() => setAttempt(undefined), feedbackMs);
        return () => window.clearTimeout(timer);
    }, [attempt]);
    const { icon, label } = feedback[attempt?.state ?? 'idle'];
    const copy = () =>
        Promise.resolve()
            .then(() => navigator.clipboard.writeText(value))
            .then(
                () => setAttempt({ state: 'copied' }),
                () => setAttempt({ state: 'failed' })
            );
    return (
        <Button type="button" variant={variant} className={cn('min-h-11 min-w-24', className)} onClick={copy}>
            <Icon name={icon} size={14} />
            <span aria-live="polite">{label}</span>
        </Button>
    );
}
