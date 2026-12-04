import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { useMember } from '~/lib/member';
import { roleNames } from '~/lib/team';
import { useSignOut } from '~/lib/use-sign-out';

export function AccountMenu(): ReactNode {
    const leave = useSignOut();
    const member = useMember();
    const admin = member?.role === 'admin';

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-lg" className="max-md:hidden" aria-label="Account menu">
                    <Icon name="circle-user" size={18} />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
                {member && (
                    <>
                        <div className="px-2 py-1.5 text-sm font-medium">
                            {member.name}
                            <span className="text-muted-foreground block text-xs font-normal">{roleNames[member.role]}</span>
                        </div>
                        <DropdownMenuSeparator />
                    </>
                )}
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to="/">Dashboard</Link>
                </DropdownMenuItem>
                {admin && (
                    <>
                        <DropdownMenuItem asChild className="min-h-10">
                            <Link to="/setup">Setup guide</Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="min-h-10">
                            <Link to="/team">Team</Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="min-h-10">
                            <Link to="/uninstall">Uninstall</Link>
                        </DropdownMenuItem>
                    </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to="/settings">Settings</Link>
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" onSelect={() => void leave()}>
                    Sign out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
