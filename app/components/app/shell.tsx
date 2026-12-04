import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouteContext } from '@tanstack/react-router';
import { AccountMenu } from '~/components/app/account-menu';
import { ThemeSwitcher } from '~/components/app/theme-switcher';
import { JobSearch } from '~/components/dashboard/job-search';
import { LimitsDialog } from '~/components/dashboard/limits-dialog';
import { ResetOwnerWarning } from '~/components/dashboard/reset-owner-warning';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Logo } from '~/components/ui/logo';
import { productName } from '~/lib/brand';
import { useIsAdmin, useMember } from '~/lib/member';
import { limitsQuery } from '~/lib/snapshot';

export function Brand(): ReactNode {
    return (
        <div className="flex min-w-0 items-center gap-3.5">
            <img src="/defective-code-mark.png" alt="" width={36} height={36} className="size-9 shrink-0" />
            <span className="text-base leading-none font-bold tracking-[-0.025em] whitespace-nowrap sm:text-[19px]">{productName}</span>
        </div>
    );
}

export function FooterLogo(): ReactNode {
    return (
        <a href="https://defectivecode.com/" aria-label="Defective Code website" className="inline-flex min-h-11 w-36 items-center rounded">
            <Logo />
        </a>
    );
}

function Actions(): ReactNode {
    const { data: limits } = useQuery(limitsQuery());
    const admin = useIsAdmin();
    return (
        <>
            <Button asChild variant="outline" className="hidden min-h-10 md:inline-flex">
                <Link to="/builder">Workflow builder</Link>
            </Button>
            <JobSearch />
            {admin && limits && <LimitsDialog limits={limits} />}
            <AccountMenu />
        </>
    );
}

export function Shell({ signedIn = true, children }: { signedIn?: boolean; children: ReactNode }): ReactNode {
    const resetOwnerEnabled = useRouteContext({ strict: false, select: (context) => context.resetOwnerEnabled });
    const member = useMember();
    return (
        <>
            {signedIn && member?.role === 'admin' && <ThemeSwitcher session={member.sessionId} />}
            <a href="#main" className="bg-card sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:p-3">
                Skip to content
            </a>
            <header data-slot="site-header" className="bg-card text-foreground border-t-brand-red border-t-[3px] border-b">
                <div className="frame flex min-h-16 flex-wrap items-center justify-between gap-3 py-2">
                    {signedIn ? (
                        <Link to="/" aria-label={`${productName} dashboard`} className="inline-flex min-h-11 min-w-0 items-center rounded">
                            <Brand />
                        </Link>
                    ) : (
                        <Brand />
                    )}
                    {signedIn && (
                        <div className="ms-auto flex items-center gap-2">
                            <Actions />
                        </div>
                    )}
                </div>
            </header>
            <main id="main" className="frame space-y-6 pt-6 pb-7 sm:space-y-10 sm:pt-8">
                {resetOwnerEnabled && <ResetOwnerWarning />}
                {children}
            </main>
            <footer className="bg-night mt-auto text-white">
                <div className="frame flex min-h-20 flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4">
                    <FooterLogo />
                    <p className="text-sm text-white/80">© {new Date().getFullYear()} Defective Code</p>
                </div>
            </footer>
        </>
    );
}
