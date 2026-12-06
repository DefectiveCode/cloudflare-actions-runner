import { useState, type ReactNode } from 'react';
import { LimitsForm } from '~/components/dashboard/limits-form';
import { Button } from '~/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Icon } from '~/components/ui/icon';
import { limitsIntro, type Limits } from '~/lib/limits';

type LimitsDialogProps = {
    limits: Limits;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    onCloseAutoFocus?: (event: Event) => void;
};

export function LimitsDialog({ limits, open, onOpenChange, onCloseAutoFocus }: LimitsDialogProps): ReactNode {
    const [own, setOwn] = useState(false);
    const setOpen = onOpenChange ?? setOwn;
    return (
        <Dialog open={open ?? own} onOpenChange={setOpen}>
            {open === undefined && (
                <DialogTrigger asChild>
                    <Button variant="outline" className="min-h-10 max-md:hidden">
                        <Icon name="sliders" size={14} />
                        Runner limits
                    </Button>
                </DialogTrigger>
            )}
            <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain" onCloseAutoFocus={onCloseAutoFocus}>
                <header className="space-y-1.5 pr-10">
                    <DialogTitle className="text-2xl leading-tight">Runner limits</DialogTitle>
                    <DialogDescription>{limitsIntro}</DialogDescription>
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
