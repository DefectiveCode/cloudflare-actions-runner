import { useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Separator } from '~/components/ui/separator';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '~/components/ui/sheet';
import type { Limits } from '~/lib/limits';
import { useMember } from '~/lib/member';
import { roleNames } from '~/lib/team';
import { useSignOut } from '~/lib/use-sign-out';

const item = 'min-h-11 w-full justify-start px-2 text-[15px]';

function Item({ to, children }: { to: '/builder' | '/setup' | '/team' | '/health' | '/settings' | '/uninstall'; children: ReactNode }): ReactNode {
    return (
        <li>
            <SheetClose asChild>
                <Button asChild variant="ghost" className={item}>
                    <Link to={to}>{children}</Link>
                </Button>
            </SheetClose>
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

    function editLimits(): void {
        openingLimits.current = true;
        setOpen(false);
        setEditingLimits(true);
    }

    return (
        <div className="md:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger asChild>
                    <Button variant="outline" size="icon" className="size-10.5" aria-label="Menu">
                        <Icon name="bars" size={18} />
                    </Button>
                </SheetTrigger>
                <SheetContent
                    onCloseAutoFocus={(event) => {
                        if (openingLimits.current) event.preventDefault();
                        openingLimits.current = false;
                    }}
                >
                    <header className="pr-12">
                        <SheetTitle className="wrap-anywhere">{member?.name ?? 'Menu'}</SheetTitle>
                        <SheetDescription>{member ? roleNames[member.role] : 'Navigation'}</SheetDescription>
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
                </SheetContent>
            </Sheet>
            {limits && <LimitsDialog limits={limits} open={editingLimits} onOpenChange={setEditingLimits} />}
        </div>
    );
}
