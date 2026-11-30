import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Separator } from '~/components/ui/separator';
import { limitFields, limitsSchema, minimumLimit, saveLimits, type Limits } from '~/lib/limits';

export function LimitsDialog({ limits }: { limits: Limits }): ReactNode {
    const [open, setOpen] = useState(false);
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
        saveLimits(parsed.data);
        setOpen(false);
    }
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" className="min-h-10 border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white">
                    <Icon name="sliders" size={14} />
                    Runner limits
                </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain">
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Browser-local preview</p>
                    <DialogTitle className="text-2xl leading-tight">Runner limits</DialogTitle>
                    <DialogDescription>
                        Saved in this browser only. These values do not change the policy enforced by an installation.
                    </DialogDescription>
                </header>
                <form
                    onSubmit={save}
                    onInput={(event) => (event.currentTarget.elements.namedItem('unclaimed') as HTMLInputElement).setCustomValidity('')}
                    className="space-y-5"
                >
                    {limitFields.map(({ name, label, max, hint }) => (
                        <div key={name} className="space-y-1.5">
                            <Label htmlFor={`limit-${name}`}>{label}</Label>
                            <Input
                                id={`limit-${name}`}
                                name={name}
                                type="number"
                                min={minimumLimit}
                                max={max}
                                step={1}
                                inputMode="numeric"
                                defaultValue={limits[name]}
                                required
                                aria-describedby={`hint-${name}`}
                                className="h-11 font-mono"
                            />
                            <p id={`hint-${name}`} className="text-muted-foreground text-xs">
                                {hint} Range: {minimumLimit}–{max}.
                            </p>
                        </div>
                    ))}
                    <Separator />
                    <div className="flex justify-end gap-2">
                        <DialogClose asChild>
                            <Button type="button" variant="ghost" className="min-h-11">
                                Cancel
                            </Button>
                        </DialogClose>
                        <Button type="submit" className="min-h-11">
                            Save limits
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
