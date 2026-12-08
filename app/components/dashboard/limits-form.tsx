import type { FormEvent, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Field } from '~/components/app/field';
import { FormFooter } from '~/components/app/form-footer';
import { Button } from '~/components/ui/button';
import { Help } from '~/components/dashboard/job-field';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { validatedForm } from '~/lib/form';
import { forks, limitFields, limitsSchema, spendingCap, type Limits } from '~/lib/limits';
import { liveKeys } from '~/lib/live/keys';
import { useNotifiedMutation } from '~/lib/notify';
import { saveLimits } from '~/lib/snapshot';

export function LimitsForm({
    limits,
    onSaved,
    submitLabel,
    variant = 'default',
}: {
    limits: Limits;
    onSaved: () => void;
    submitLabel: string;
    variant?: 'default' | 'brand';
}): ReactNode {
    const queryClient = useQueryClient();
    const submitLimits = useServerFn(saveLimits);
    const mutation = useNotifiedMutation({
        success: 'Limits saved.',
        mutationFn: (data: Limits) => submitLimits({ data }),
        onSuccess: async () => {
            await Promise.all([liveKeys.snapshot, liveKeys.limits].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
            onSaved();
        },
        inlineError: true,
    });
    function save(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const limits = validatedForm(limitsSchema, event.currentTarget);
        if (limits) mutation.mutate(limits);
    }
    return (
        <form
            key={Object.values(limits).join('-')}
            onSubmit={save}
            onInput={(event) => {
                mutation.reset();
                for (const name of ['unclaimed', spendingCap.name]) {
                    (event.currentTarget.elements.namedItem(name) as HTMLInputElement).setCustomValidity('');
                }
            }}
            className="space-y-5"
        >
            {limitFields.map(({ name, label, min, hint }) => (
                <div key={name} className="space-y-1.5">
                    <Label htmlFor={`limit-${name}`}>{label}</Label>
                    <Input
                        id={`limit-${name}`}
                        name={name}
                        type="number"
                        min={min}
                        step={1}
                        inputMode="numeric"
                        defaultValue={limits[name]}
                        required
                        aria-describedby={`hint-${name}`}
                        className="h-11 font-mono"
                    />
                    <p id={`hint-${name}`} className="text-muted-foreground text-xs">
                        {hint} Minimum {min}.
                    </p>
                </div>
            ))}
            <Field
                name={spendingCap.name}
                label={spendingCap.label}
                hint={spendingCap.hint}
                help={spendingCap.help}
                type="number"
                step="any"
                inputMode="decimal"
                defaultValue={limits.spendingCap ?? ''}
                required={false}
                className="font-mono"
            />
            <div className="flex items-center gap-2">
                <input
                    id={`limit-${forks.name}`}
                    name={forks.name}
                    type="checkbox"
                    defaultChecked={limits.forks}
                    className="accent-primary size-4 shrink-0 cursor-pointer"
                />
                <Label htmlFor={`limit-${forks.name}`} className="cursor-pointer">
                    {forks.label}
                </Label>
                <Help field={forks.label}>
                    {forks.help}{' '}
                    <a href={forks.approvalDocs} target="_blank" rel="noopener noreferrer" className="underline">
                        GitHub’s approval setting
                    </a>
                </Help>
            </div>
            <FormFooter error={mutation.error?.message}>
                <Button type="submit" variant={variant} className="min-h-11" pending={mutation.isPending}>
                    {submitLabel}
                </Button>
            </FormFooter>
        </form>
    );
}
