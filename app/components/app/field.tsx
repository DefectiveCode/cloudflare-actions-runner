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
    status,
    className,
    ...props
}: { name: string; label: string; hint?: ReactNode; error?: string; help?: ReactNode; status?: ReactNode } & ComponentProps<'input'>): ReactNode {
    const described = [status && `${name}-status`, hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ');
    return (
        <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Label htmlFor={name}>{label}</Label>
                {help && <Help field={label}>{help}</Help>}
                {status && <span id={`${name}-status`}>{status}</span>}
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
