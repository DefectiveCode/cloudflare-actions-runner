import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { buttonVariants } from '~/components/ui/button';
import { useIsAdmin } from '~/lib/member';

const pages = [
    ['/settings', 'Your settings'],
    ['/settings/limits', 'Limits'],
    ['/settings/installation', 'Installation'],
] as const;

const tab = (variant: 'default' | 'outline') => ({ className: buttonVariants({ variant, className: 'min-h-11' }) });

export function SettingsHeader(): ReactNode {
    const admin = useIsAdmin();
    return (
        <div className="space-y-4">
            <h1 className="page-title">Settings</h1>
            {admin && (
                <nav aria-label="Settings" className="flex flex-wrap gap-2">
                    {pages.map(([to, label]) => (
                        <Link key={to} to={to} activeOptions={{ exact: true }} activeProps={tab('default')} inactiveProps={tab('outline')}>
                            {label}
                        </Link>
                    ))}
                </nav>
            )}
        </div>
    );
}
