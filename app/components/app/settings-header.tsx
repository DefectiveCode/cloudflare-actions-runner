import type { ReactNode } from 'react';
import { Link, useMatchRoute } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { useIsAdmin } from '~/lib/member';

const pages = [
    ['/settings', 'Your settings'],
    ['/settings/installation', 'Installation'],
] as const;

export function SettingsHeader(): ReactNode {
    const admin = useIsAdmin();
    const matchRoute = useMatchRoute();
    return (
        <div className="space-y-4">
            <h1 className="page-title">Settings</h1>
            {admin && (
                <nav aria-label="Settings" className="flex flex-wrap gap-2">
                    {pages.map(([to, label]) => (
                        <Button key={to} asChild variant={matchRoute({ to }) ? 'default' : 'outline'} className="min-h-11">
                            <Link to={to} activeOptions={{ exact: true }}>
                                {label}
                            </Link>
                        </Button>
                    ))}
                </nav>
            )}
        </div>
    );
}
