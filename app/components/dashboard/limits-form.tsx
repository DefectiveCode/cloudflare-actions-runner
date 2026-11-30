import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Separator } from '~/components/ui/separator';
import { limitFields, limitsSchema, type Limits } from '~/lib/limits';
import { saveLimits, snapshotQuery } from '~/lib/snapshot';

export function LimitsForm({ limits, onSaved, children }: { limits: Limits; onSaved: () => void; children: ReactNode }): ReactNode {
    const queryClient = useQueryClient();
    const submitLimits = useServerFn(saveLimits);
    const mutation = useMutation({
        mutationFn: (data: Limits) => submitLimits({ data }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: snapshotQuery().queryKey });
            onSaved();
        },
    });
    function save(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const form = event.currentTarget;
        const parsed = limitsSchema.safeParse(Object.fromEntries(new FormData(form)));
        if (!parsed.success) {
            const [issue] = parsed.error.issues;
            const input = form.elements.namedItem(String(issue?.path[0])) as HTMLInputElement;
            input.setCustomValidity(issue?.message ?? '');
            input.reportValidity();
            return;
        }
        mutation.mutate(parsed.data);
    }
    return (
        <form
            onSubmit={save}
            onInput={(event) => (event.currentTarget.elements.namedItem('unclaimed') as HTMLInputElement).setCustomValidity('')}
            className="space-y-5"
        >
            {limitFields.map(({ name, label, min, max, hint }) => (
                <div key={name} className="space-y-1.5">
                    <Label htmlFor={`limit-${name}`}>{label}</Label>
                    <Input
                        id={`limit-${name}`}
                        name={name}
                        type="number"
                        min={min}
                        max={max}
                        step={1}
                        inputMode="numeric"
                        defaultValue={limits[name]}
                        required
                        aria-describedby={`hint-${name}`}
                        className="h-11 font-mono"
                    />
                    <p id={`hint-${name}`} className="text-muted-foreground text-xs">
                        {hint} Range: {min}–{max}.
                    </p>
                </div>
            ))}
            {mutation.error && (
                <p role="alert" className="text-destructive text-sm">
                    {mutation.error.message}
                </p>
            )}
            <Separator />
            <div className="flex justify-end gap-2">{children}</div>
        </form>
    );
}
