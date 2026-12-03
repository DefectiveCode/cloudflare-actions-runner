import type { ComponentProps, ReactNode } from 'react';
import { Help } from '~/components/dashboard/job-field';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { cn } from '~/lib/utils';

export function Field({
    name,
    label,
    hint,
    error,
    help,
    className,
    ...props
}: { name: string; label: string; hint?: string; error?: string; help?: ReactNode } & ComponentProps<'input'>): ReactNode {
    const described = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ');
    return (
        <div className="space-y-1.5">
            <div className="flex items-center gap-1">
                <Label htmlFor={name}>{label}</Label>
                {help && <Help field={label}>{help}</Help>}
            </div>
            <Input
                id={name}
                name={name}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={described || undefined}
                className={cn('h-11', className)}
                {...props}
            />
            {hint && (
                <p id={`${name}-hint`} className="text-muted-foreground text-xs">
                    {hint}
                </p>
            )}
            {error && (
                <p id={`${name}-error`} role="alert" className="text-destructive text-sm">
                    {error}
                </p>
            )}
        </div>
    );
}
