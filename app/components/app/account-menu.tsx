import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { useMember } from '~/lib/member';
import { pages, pagesFor, type Page } from '~/lib/pages';
import { roleNames } from '~/lib/team';
import { useSignOut } from '~/lib/use-sign-out';

const listed = [pages.dashboard, pages.setup, pages.team, pages.health, pages.uninstall];

export function AccountMenu(): ReactNode {
    const signOut = useSignOut();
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
                {pagesFor<Page>(admin, listed).map(({ to, title }) => (
                    <DropdownMenuItem key={to} asChild className="min-h-10">
                        <Link to={to}>{title}</Link>
                    </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to={pages.settings.to}>{pages.settings.title}</Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                    className="min-h-10"
                    disabled={signOut.isPending}
                    onSelect={(event) => {
                        event.preventDefault();
                        signOut.mutate();
                    }}
                >
                    {signOut.isPending ? 'Signing out…' : 'Sign out'}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
