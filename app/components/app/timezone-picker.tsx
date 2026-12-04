import { useState, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '~/components/ui/command';
import { Icon } from '~/components/ui/icon';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';

const zones = (current: string) => [...new Set(['UTC', current, ...Intl.supportedValuesOf('timeZone')])].sort();

type TimezonePickerProps = { value: string; label?: string; disabled: boolean; onChange: (timeZone: string) => void };

export function TimezonePicker({ value, label = 'Time zone', disabled, onChange }: TimezonePickerProps): ReactNode {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    aria-label={label}
                    disabled={disabled}
                    className="min-h-11 w-full max-w-sm justify-between"
                >
                    <span className="truncate">{value}</span>
                    <Icon name="chevron-down" size={12} />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64">
                <Command label="Time zones">
                    <CommandInput placeholder="Search time zones…" />
                    <CommandList>
                        <CommandEmpty>No time zone matches</CommandEmpty>
                        <CommandGroup>
                            {zones(value).map((zone) => (
                                <CommandItem
                                    key={zone}
                                    value={zone}
                                    keywords={[zone.replaceAll('_', ' ').replaceAll('/', ' ')]}
                                    className="min-h-9 justify-between"
                                    onSelect={() => {
                                        setOpen(false);
                                        if (zone !== value) onChange(zone);
                                    }}
                                >
                                    {zone}
                                    {zone === value && <Icon name="check" size={12} />}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
