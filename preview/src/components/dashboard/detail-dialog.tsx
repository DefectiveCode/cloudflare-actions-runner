import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Dialog, DialogContent, DialogTrigger } from '~/components/ui/dialog';
import { Separator } from '~/components/ui/separator';

export type DetailControl = {
    trigger?: ReactElement;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
};

export function DetailDialog({ trigger, open, onOpenChange, onCloseAutoFocus, children }: DetailControl & { children: ReactNode }): ReactNode {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                className="max-h-[90dvh] grid-cols-1 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-w-xl"
                onCloseAutoFocus={onCloseAutoFocus}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement).focus();
                }}
            >
                {children}
            </DialogContent>
        </Dialog>
    );
}

export function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <section className="min-w-0">
            <Separator className="mb-4" />
            <h3 className="mb-3 font-semibold">{title}</h3>
            {children}
        </section>
    );
}
