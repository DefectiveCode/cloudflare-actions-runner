import type { ReactNode } from 'react';
import { ToggleGroup } from 'radix-ui';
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
}: {
    label: string;
    value: T;
    options: readonly (readonly [T, ReactNode])[];
    onChange: (value: T) => void;
    className?: string;
    itemClassName?: string;
}): ReactNode {
    return (
        <RadioGroup
            aria-label={label}
            orientation="horizontal"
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

export function ToggleButtons<T extends string>({
    label,
    values,
    options,
    onChange,
}: {
    label: string;
    values: readonly T[];
    options: readonly T[];
    onChange: (values: T[]) => void;
}): ReactNode {
    return (
        <ToggleGroup.Root type="multiple" aria-label={label} value={[...values]} onValueChange={(next) => onChange(next as T[])} className={frame}>
            {options.map((option) => (
                <ToggleGroup.Item
                    key={option}
                    value={option}
                    className="text-muted-foreground hover:bg-muted data-[state=on]:bg-primary data-[state=on]:text-primary-foreground focus-visible:ring-ring/50 min-h-9 cursor-pointer rounded-md px-3 text-xs font-semibold focus-visible:ring-[3px]"
                >
                    {option}
                </ToggleGroup.Item>
            ))}
        </ToggleGroup.Root>
    );
}
