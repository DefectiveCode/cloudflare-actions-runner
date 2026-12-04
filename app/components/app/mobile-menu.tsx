import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Separator } from '~/components/ui/separator';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '~/components/ui/dialog';
import type { Limits } from '~/lib/limits';
import { useMember } from '~/lib/member';
import { roleNames } from '~/lib/team';
import { useSignOut } from '~/lib/use-sign-out';

const item = 'min-h-11 w-full justify-start px-2 text-[15px]';

const drawer =
    'bg-card data-[state=open]:animate-in data-[state=open]:slide-in-from-right top-0 right-0 left-auto flex h-dvh w-[min(20rem,85vw)] max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-y-auto overscroll-contain rounded-none border-y-0 border-r-0 p-4 sm:max-w-none';

const desktop = '(min-width: 48rem)';

function Item({ to, children }: { to: '/builder' | '/setup' | '/team' | '/health' | '/settings' | '/uninstall'; children: ReactNode }): ReactNode {
    return (
        <li>
            <DialogClose asChild>
                <Button asChild variant="ghost" className={item}>
                    <Link to={to}>{children}</Link>
                </Button>
            </DialogClose>
        </li>
    );
}

export function MobileMenu({ limits }: { limits: Limits | undefined }): ReactNode {
    const member = useMember();
    const admin = member?.role === 'admin';
    const signOut = useSignOut();
    const [open, setOpen] = useState(false);
    const [editingLimits, setEditingLimits] = useState(false);
    const openingLimits = useRef(false);
    const trigger = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        const wide = matchMedia(desktop);
        const close = () => wide.matches && setOpen(false);
        wide.addEventListener('change', close);
        return () => wide.removeEventListener('change', close);
    }, [open]);

    function editLimits(): void {
        openingLimits.current = true;
        setOpen(false);
        setEditingLimits(true);
    }

    return (
        <div className="md:hidden">
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                    <Button ref={trigger} variant="outline" size="icon" className="size-10.5" aria-label="Menu">
                        <Icon name="bars" size={18} />
                    </Button>
                </DialogTrigger>
                <DialogContent
                    className={drawer}
                    onCloseAutoFocus={(event) => {
                        if (openingLimits.current) event.preventDefault();
                        openingLimits.current = false;
                    }}
                >
                    <header className="pr-12">
                        <DialogTitle className="text-base wrap-anywhere">{member?.name ?? 'Menu'}</DialogTitle>
                        <DialogDescription className="text-xs">{member ? roleNames[member.role] : 'Navigation'}</DialogDescription>
                    </header>
                    <Separator />
                    <nav aria-label="Menu">
                        <ul>
                            <Item to="/builder">Workflow builder</Item>
                            {admin && limits && (
                                <li>
                                    <Button variant="ghost" className={item} onClick={editLimits}>
                                        Runner limits
                                    </Button>
                                </li>
                            )}
                            {admin && <Item to="/setup">Setup guide</Item>}
                            {admin && <Item to="/team">Team</Item>}
                            <Item to="/health">Health</Item>
                            <Item to="/settings">Settings</Item>
                            {admin && <Item to="/uninstall">Uninstall</Item>}
                        </ul>
                    </nav>
                    <Separator />
                    <Button variant="ghost" className={item} onClick={() => void signOut()}>
                        Sign out
                    </Button>
                </DialogContent>
            </Dialog>
            {limits && (
                <LimitsDialog
                    limits={limits}
                    open={editingLimits}
                    onOpenChange={setEditingLimits}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        trigger.current?.focus();
                    }}
                />
            )}
        </div>
    );
}
