import { useState, type ReactNode } from 'react';
import { CodeBlock } from '~/components/app/code-block';
import { Segmented } from '~/components/app/segmented';
import { External } from '~/components/dashboard/external';
import { Button } from '~/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '~/components/ui/command';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { instanceNames, sizeText, type InstanceType } from '~/lib/cloudflare';
import { builtLabel, customFields, exampleWorkflow, fieldError, stepped, type CustomInput } from '~/lib/workflow-builder';
import { cn } from '~/lib/utils';

const sizes = [...instanceNames, 'custom'] as const;

const sizeOptions = sizes.map(
    (size) =>
        [
            size,
            <span className="flex flex-col items-start py-1.5 text-left">
                <span>{size === 'custom' ? 'Custom' : size}</span>
                <span className="text-[11px] font-normal">{size === 'custom' ? 'Your own CPU, RAM, disk' : sizeText(size)}</span>
            </span>,
        ] as const
);

function CustomFields({ value, onChange }: { value: CustomInput; onChange: (value: CustomInput) => void }): ReactNode {
    return (
        <div className="grid gap-4 sm:grid-cols-3">
            {customFields.map(({ key, label, unit, step }) => {
                const error = fieldError(key, value[key], unit);
                const set = (next: string) => onChange({ ...value, [key]: next });
                return (
                    <div key={key} className="space-y-1.5">
                        <Label htmlFor={`size-${key}`}>
                            {label} ({unit})
                        </Label>
                        <div className="flex gap-1">
                            <Button
                                type="button"
                                variant="outline"
                                className="size-11 shrink-0"
                                aria-label={`Less ${label}`}
                                onClick={() => set(stepped(key, value[key], step, -1))}
                            >
                                −
                            </Button>
                            <Input
                                id={`size-${key}`}
                                type="number"
                                step="any"
                                inputMode="decimal"
                                value={value[key]}
                                onChange={(event) => set(event.target.value)}
                                aria-invalid={!!error}
                                aria-describedby={error && `size-${key}-error`}
                                className="h-11 [appearance:textfield] text-center font-mono [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                className="size-11 shrink-0"
                                aria-label={`More ${label}`}
                                onClick={() => set(stepped(key, value[key], step, 1))}
                            >
                                +
                            </Button>
                        </div>
                        {error && (
                            <p id={`size-${key}-error`} role="alert" className="text-destructive text-xs">
                                {error}
                            </p>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

function RepositoryPicker({ repositories }: { repositories: readonly string[] }): ReactNode {
    const [repository, setRepository] = useState<string>();
    return (
        <div className="space-y-2">
            <p className="text-sm font-medium">Run it</p>
            <Command label="Repository" className="h-auto rounded-lg border">
                <CommandInput placeholder="Choose a repository…" />
                <CommandList className="max-h-40">
                    <CommandEmpty>No repository matches.</CommandEmpty>
                    {repositories.map((name) => (
                        <CommandItem key={name} value={name} onSelect={() => setRepository(name)} className="min-h-10 cursor-pointer">
                            <Icon name="check" size={12} className={cn(repository !== name && 'invisible')} />
                            <span className="wrap-anywhere">{name}</span>
                        </CommandItem>
                    ))}
                </CommandList>
            </Command>
            <div className="min-h-11">
                {repository && <External href={`https://github.com/${repository}/actions`}>Open Actions for {repository}</External>}
            </div>
        </div>
    );
}

export function WorkflowBuilder({ repositories }: { repositories: readonly string[] }): ReactNode {
    const [size, setSize] = useState<InstanceType | 'custom'>('standard-2');
    const [custom, setCustom] = useState<CustomInput>({ cpu: '2', ram: '8', disk: '16' });
    const label = builtLabel(size === 'custom' ? custom : size);
    return (
        <div className="space-y-5">
            <div className="space-y-2">
                <p className="text-sm font-medium">Size</p>
                <Segmented label="Size" value={size} options={sizeOptions} onChange={setSize} className="flex-wrap" />
            </div>
            {size === 'custom' && <CustomFields value={custom} onChange={setCustom} />}
            {label ? (
                <>
                    <div className="space-y-2">
                        <p className="text-sm font-medium">The line to use</p>
                        <CodeBlock lang="yaml" code={`runs-on: ${label}`} />
                    </div>
                    <div className="space-y-2">
                        <p className="text-sm font-medium">
                            A complete workflow, for <code className="font-mono">.github/workflows/runner-test.yml</code>
                        </p>
                        <CodeBlock lang="yaml" code={exampleWorkflow(label)} />
                    </div>
                </>
            ) : (
                <p role="status" className="text-muted-foreground text-sm">
                    Fix the values above to get the line.
                </p>
            )}
            {repositories.length > 0 && <RepositoryPicker repositories={repositories} />}
        </div>
    );
}
