import type { ReactNode } from 'react';
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio-group';
import { cn } from '~/lib/utils';

const frame = 'bg-card flex gap-0 rounded-lg border p-0.5';

export function Segmented<T extends string>({
    label,
    value,
    options,
    onChange,
    className,
    itemClassName,
    disabled,
}: {
    label: string;
    value: T;
    options: readonly (readonly [T, ReactNode])[];
    onChange: (value: T) => void;
    className?: string;
    itemClassName?: string;
    disabled?: boolean;
}): ReactNode {
    return (
        <RadioGroup
            aria-label={label}
            orientation="horizontal"
            disabled={disabled}
            value={value}
            onValueChange={(next) => onChange(next as T)}
            className={cn(frame, className)}
        >
            {options.map(([option, text]) => (
                <RadioGroupItem
                    key={option}
                    value={option}
                    className={cn(
                        'text-muted-foreground hover:bg-muted data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground aspect-auto h-auto min-h-9 w-auto rounded-md border-0 px-3 text-xs font-semibold shadow-none focus-visible:ring-[3px]',
                        itemClassName
                    )}
                >
                    {text}
                </RadioGroupItem>
            ))}
        </RadioGroup>
    );
}
