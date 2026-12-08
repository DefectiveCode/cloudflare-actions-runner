import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    AlertDialogTrigger,
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { uninstall } from '~/lib/auth';
import { useNotifiedMutation } from '~/lib/notify';
import { uninstallWord } from '~/lib/uninstall';
import type { Uninstalled } from '~/server/coordinator';

export function UninstallDialog({ onUninstalled }: { onUninstalled: (result: Uninstalled) => void }): ReactNode {
    const queryClient = useQueryClient();
    const [typed, setTyped] = useState('');
    const submit = useServerFn(uninstall);
    const mutation = useNotifiedMutation({
        mutationFn: () => submit({ data: { confirmation: typed } }),
        onSuccess: (result) => {
            queryClient.clear();
            onUninstalled(result);
        },
        inlineError: true,
    });

    function confirm(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        mutation.mutate();
    }

    return (
        <AlertDialog
            onOpenChange={() => {
                setTyped('');
                mutation.reset();
            }}
        >
            <AlertDialogTrigger asChild>
                <Button variant="destructive" className="min-h-11 w-full sm:w-auto">
                    Uninstall
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent
                className="max-h-[90dvh] overflow-y-auto overscroll-contain"
                onEscapeKeyDown={(event) => mutation.isPending && event.preventDefault()}
            >
                <header className="space-y-1.5">
                    <p className="eyebrow">Installation</p>
                    <AlertDialogTitle className="text-2xl leading-tight">Uninstall this installation?</AlertDialogTitle>
                    <AlertDialogDescription>Running jobs fail and all stored data is erased. This cannot be undone.</AlertDialogDescription>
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
                            Uninstall did not finish: {mutation.error.message.replace(/\.$/, '')}. No new runners will start. Try again.
                        </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                        <AlertDialogCancel asChild>
                            <Button type="button" variant="ghost" disabled={mutation.isPending} className="min-h-11">
                                Cancel
                            </Button>
                        </AlertDialogCancel>
                        <Button
                            type="submit"
                            variant="destructive"
                            disabled={typed !== uninstallWord}
                            pending={mutation.isPending}
                            pendingText="Uninstalling…"
                            className="min-h-11"
                        >
                            Uninstall
                        </Button>
                    </div>
                </form>
            </AlertDialogContent>
        </AlertDialog>
    );
}
