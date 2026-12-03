import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChangePasswordDialog, SignOutOthersDialog } from '~/components/app/account-dialogs';
import { useCanLinkGitHub, useLinkGitHub } from '~/components/app/link-github';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { authClient, authenticated } from '~/lib/auth-client';
import { useMember } from '~/lib/member';
import { signInPath } from '~/lib/session';
import { roleNames } from '~/lib/team';

export function AccountMenu(): ReactNode {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const member = useMember();
    const admin = member?.role === 'admin';
    const canLink = useCanLinkGitHub();
    const link = useLinkGitHub();
    const [dialog, setDialog] = useState<'password' | 'sessions' | null>(null);
    const dialogProps = (name: 'password' | 'sessions') => ({
        open: dialog === name,
        onOpenChange: (open: boolean) => setDialog(open ? name : null),
    });

    async function leave(): Promise<void> {
        await authenticated(authClient.signOut());
        await navigate({ to: signInPath });
        queryClient.clear();
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon-lg" aria-label="Account menu">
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
                    <DropdownMenuItem asChild className="min-h-10 md:hidden">
                        <Link to="/builder">Workflow builder</Link>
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
                    {canLink && (
                        <>
                            <DropdownMenuItem
                                className="min-h-10 data-[disabled]:opacity-50"
                                disabled={link.isPending}
                                onSelect={(event) => {
                                    event.preventDefault();
                                    link.mutate();
                                }}
                            >
                                Link your GitHub account
                            </DropdownMenuItem>
                            {link.error && (
                                <p role="alert" className="text-destructive max-w-52 px-2 py-1.5 text-sm">
                                    {link.error.message}
                                </p>
                            )}
                        </>
                    )}
                    {member?.password && (
                        <DropdownMenuItem className="min-h-10" onSelect={() => setDialog('password')}>
                            Change password
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem className="min-h-10" onSelect={() => setDialog('sessions')}>
                        Sign out other sessions
                    </DropdownMenuItem>
                    <DropdownMenuItem className="min-h-10" onSelect={() => void leave()}>
                        Sign out
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <ChangePasswordDialog {...dialogProps('password')} />
            <SignOutOthersDialog {...dialogProps('sessions')} />
        </>
    );
}
