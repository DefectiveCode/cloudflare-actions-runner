import { useState, type ReactNode } from 'react';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { Button } from '~/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import type { Limits } from '~/lib/limits';

export function LimitsDialog({ limits }: { limits: Limits }): ReactNode {
    const [open, setOpen] = useState(false);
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
                    <p className="eyebrow">Installation</p>
                    <DialogTitle className="text-2xl leading-tight">Runner limits</DialogTitle>
                    <DialogDescription>Applies to new runners on this installation.</DialogDescription>
                </header>
                <LimitsForm limits={limits} onSaved={() => setOpen(false)}>
                    <DialogClose asChild>
                        <Button type="button" variant="ghost" className="min-h-11">
                            Cancel
                        </Button>
                    </DialogClose>
                    <Button type="submit" className="min-h-11">
                        Save limits
                    </Button>
                </LimitsForm>
            </DialogContent>
        </Dialog>
    );
}
