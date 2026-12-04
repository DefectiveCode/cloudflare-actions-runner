import { useState, type ReactNode } from 'react';
import { CodeBlock } from '~/components/app/code-block';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio-group';
import { instanceNames, instanceTypes, type InstanceType } from '~/lib/cloudflare';
import { builtLabel, customFields, exampleWorkflow, fieldError, minimumText, type CustomInput } from '~/lib/workflow-builder';
import { cn } from '~/lib/utils';

type Size = InstanceType | 'custom';

function SizeCard({ value, name, className, children }: { value: Size; name: string; className?: string; children: ReactNode }): ReactNode {
    return (
        <RadioGroupItem
            value={value}
            className={cn(
                'group bg-card text-foreground border-border hover:bg-muted data-[state=checked]:ring-primary flex aspect-auto h-auto w-full flex-col items-start justify-start gap-1 rounded-lg p-3 text-left shadow-none focus-visible:ring-[3px] data-[state=checked]:ring-1',
                className
            )}
        >
            <span className="flex w-full items-center justify-between gap-1">
                <span className="text-sm font-semibold">{name}</span>
                <span className="bg-primary text-primary-foreground invisible grid size-4 shrink-0 place-items-center rounded-full group-data-[state=checked]:visible">
                    <Icon name="check" size={9} />
                </span>
            </span>
            <span className="text-muted-foreground text-xs leading-5">{children}</span>
        </RadioGroupItem>
    );
}

function SizePicker({ value, onChange }: { value: Size; onChange: (value: Size) => void }): ReactNode {
    return (
        <div className="@container">
            <RadioGroup aria-label="Size" value={value} onValueChange={(next) => onChange(next as Size)} className="grid-cols-2 @md:grid-cols-4">
                {instanceNames.map((name) => (
                    <SizeCard key={name} value={name} name={name}>
                        <span className="block">{instanceTypes[name].vcpu} vCPU</span>
                        <span className="block">{instanceTypes[name].memoryGib} GiB RAM</span>
                        <span className="block">{instanceTypes[name].diskGb} GB disk</span>
                    </SizeCard>
                ))}
                <SizeCard value="custom" name="Custom" className="col-span-2">
                    Set the CPU, RAM and disk yourself.
                </SizeCard>
            </RadioGroup>
        </div>
    );
}

function CustomFields({ value, onChange }: { value: CustomInput; onChange: (value: CustomInput) => void }): ReactNode {
    return (
        <div className="bg-muted/50 grid gap-4 rounded-lg border p-3 sm:grid-cols-3">
            {customFields.map(({ key, label, unit }) => {
                const error = fieldError(key, value[key], unit);
                return (
                    <div key={key} className="space-y-1.5">
                        <Label htmlFor={`size-${key}`}>{label}</Label>
                        <div className="relative">
                            <Input
                                id={`size-${key}`}
                                type="number"
                                step="any"
                                inputMode="decimal"
                                value={value[key]}
                                onChange={(event) => onChange({ ...value, [key]: event.target.value })}
                                aria-invalid={!!error}
                                aria-describedby={`size-${key}-hint`}
                                className="bg-card h-11 [appearance:textfield] pe-14 font-mono [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <span className="text-muted-foreground pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs">
                                {unit}
                            </span>
                        </div>
                        <p
                            id={`size-${key}-hint`}
                            role={error && 'alert'}
                            className={cn('text-xs', error ? 'text-destructive' : 'text-muted-foreground')}
                        >
                            {error ?? minimumText(key, unit)}
                        </p>
                    </div>
                );
            })}
        </div>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <section className="space-y-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {children}
        </section>
    );
}

export function WorkflowBuilder(): ReactNode {
    const [size, setSize] = useState<Size>('standard-2');
    const [custom, setCustom] = useState<CustomInput>({ cpu: '2', ram: '8', disk: '16' });
    const label = builtLabel(size === 'custom' ? custom : size);
    return (
        <div className="space-y-6">
            <Section title="Size">
                <SizePicker value={size} onChange={setSize} />
                {size === 'custom' && <CustomFields value={custom} onChange={setCustom} />}
            </Section>
            {label ? (
                <>
                    <Section title="The runs-on line">
                        <p className="text-muted-foreground text-sm">
                            Replace a job’s <code className="font-mono">runs-on</code> with this line to run it on Cloudflare.
                        </p>
                        <CodeBlock lang="yaml" code={`runs-on: ${label}`} />
                        <p className="text-muted-foreground text-sm">
                            The value is the runner label. GitHub fills in <code className="font-mono wrap-anywhere">{'${{ github.run_id }}'}</code>,
                            so each run gets its own runners. The rest sets the size.
                        </p>
                    </Section>
                    <Section title="Example workflow">
                        <p className="text-muted-foreground text-sm">
                            To try it from scratch, save this file in a repository. It runs on every push, and you can start it from the Actions tab
                            once it is on the default branch.
                        </p>
                        <CodeBlock lang="yaml" title=".github/workflows/runner-test.yml" code={exampleWorkflow(label)} />
                    </Section>
                </>
            ) : (
                <p role="status" className="text-muted-foreground text-sm">
                    Fix the values above to get the runs-on line.
                </p>
            )}
        </div>
    );
}
