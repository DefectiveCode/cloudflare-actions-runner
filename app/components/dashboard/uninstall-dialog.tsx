import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '~/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { uninstall } from '~/lib/auth';
import { uninstallWord } from '~/lib/uninstall';
import type { Uninstalled } from '~/server/coordinator';

export function UninstallDialog({ onUninstalled }: { onUninstalled: (result: Uninstalled) => void }): ReactNode {
    const queryClient = useQueryClient();
    const [typed, setTyped] = useState('');
    const submit = useServerFn(uninstall);
    const mutation = useMutation({
        mutationFn: () => submit({ data: { confirmation: uninstallWord } }),
        onSuccess: (result) => {
            queryClient.clear();
            onUninstalled(result);
        },
    });

    function confirm(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        mutation.mutate();
    }

    return (
        <Dialog
            onOpenChange={() => {
                setTyped('');
                mutation.reset();
            }}
        >
            <DialogTrigger asChild>
                <Button variant="destructive" className="min-h-11 w-full sm:w-auto">
                    Uninstall…
                </Button>
            </DialogTrigger>
            <DialogContent
                className="max-h-[90dvh] overflow-y-auto overscroll-contain"
                showCloseButton={!mutation.isPending}
                onEscapeKeyDown={(event) => mutation.isPending && event.preventDefault()}
                onInteractOutside={(event) => mutation.isPending && event.preventDefault()}
            >
                <header className="space-y-1.5 pr-10">
                    <p className="eyebrow">Installation</p>
                    <DialogTitle className="text-2xl leading-tight">Uninstall this installation?</DialogTitle>
                    <DialogDescription>Running jobs fail and all stored data is erased. This cannot be undone.</DialogDescription>
                </header>
                <form onSubmit={confirm} className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="confirmation">
                            Type <code className="font-mono">{uninstallWord}</code> to confirm
                        </Label>
                        <Input
                            id="confirmation"
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            className="h-11 font-mono"
                        />
                    </div>
                    {mutation.isError && (
                        <p role="alert" className="text-destructive text-sm wrap-anywhere">
                            Uninstall did not finish: {mutation.error.message}. No new runners will start. Try again.
                        </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                        <DialogClose asChild>
                            <Button type="button" variant="ghost" disabled={mutation.isPending} className="min-h-11">
                                Cancel
                            </Button>
                        </DialogClose>
                        <Button type="submit" variant="destructive" disabled={typed !== uninstallWord || mutation.isPending} className="min-h-11">
                            {mutation.isPending ? 'Uninstalling…' : 'Uninstall'}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
