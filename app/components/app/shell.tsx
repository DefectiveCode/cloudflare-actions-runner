import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useTapToggle } from '~/components/dashboard/job-field';
import { ResetOwnerWarning } from '~/components/dashboard/reset-owner-warning';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { Logo } from '~/components/ui/logo';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { signOut } from '~/lib/auth';

const dark = 'border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white';

export function Brand(): ReactNode {
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            <svg className="size-8 shrink-0" aria-hidden="true" viewBox="0 0 32 32">
                <rect width="32" height="32" rx="7" fill="var(--brand-red)" />
                <path d="m6 8 8 8-8 8h6l8-8-8-8zm10 0 8 8-8 8h5l8-8-8-8z" fill="var(--night)" />
            </svg>
            <span className="text-sm font-semibold tracking-tight sm:text-base">Cloudflare Actions Runner</span>
        </div>
    );
}

export function MockPill(): ReactNode {
    const tap = useTapToggle();
    return (
        <Tooltip open={tap.open} onOpenChange={tap.setOpen}>
            <TooltipTrigger asChild>
                <Button type="button" variant="outline" size="xs" className={`rounded-full font-normal ${dark}`} {...tap.triggerProps}>
                    Mock data
                </Button>
            </TooltipTrigger>
            <TooltipContent className="max-w-60">Illustrative installation data for design review; not real jobs</TooltipContent>
        </Tooltip>
    );
}

export function FooterLogo(): ReactNode {
    return (
        <a href="https://defectivecode.com/" aria-label="Defective Code website" className="inline-flex min-h-11 w-36 items-center rounded">
            <Logo />
        </a>
    );
}

function AccountMenu(): ReactNode {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const endSession = useServerFn(signOut);

    async function leave(): Promise<void> {
        await endSession();
        await navigate({ to: '/sign-in' });
        queryClient.clear();
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-lg" aria-label="Account menu" className={dark}>
                    <Icon name="circle-user" size={18} />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to="/">Dashboard</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to="/setup">Setup guide</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-10">
                    <Link to="/deploy">Before you deploy</Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-10" onSelect={() => void leave()}>
                    Sign out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function Shell({ actions, signedIn = true, children }: { actions?: ReactNode; signedIn?: boolean; children: ReactNode }): ReactNode {
    const resetOwnerEnabled = useRouteContext({ strict: false, select: (context) => context.resetOwnerEnabled });
    return (
        <>
            <a href="#main" className="bg-card sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:p-3">
                Skip to content
            </a>
            <header className="bg-night text-white">
                <div className="frame flex min-h-16 flex-wrap items-center justify-between gap-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <Brand />
                        <MockPill />
                    </div>
                    <div className="ms-auto flex items-center gap-2">
                        {actions}
                        {signedIn && <AccountMenu />}
                    </div>
                </div>
            </header>
            <main id="main" className="frame space-y-4 pt-6 pb-7 sm:space-y-5 sm:pt-8">
                {resetOwnerEnabled && <ResetOwnerWarning />}
                {children}
            </main>
            <footer className="bg-night mt-auto text-white">
                <div className="frame flex min-h-20 flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4">
                    <p className="text-sm text-white/80">A product built by Defective Code</p>
                    <FooterLogo />
                </div>
            </footer>
        </>
    );
}
