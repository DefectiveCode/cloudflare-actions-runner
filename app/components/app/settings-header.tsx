import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useIsAdmin } from '~/lib/member';

const pages = [
    ['/settings', 'Your settings'],
    ['/settings/installation', 'Installation'],
] as const;

export function SettingsHeader(): ReactNode {
    const admin = useIsAdmin();
    return (
        <div className="space-y-4">
            <h1 className="page-title">Settings</h1>
            {admin && (
                <nav aria-label="Settings" className="bg-card inline-flex rounded-lg border p-0.5">
                    {pages.map(([to, label]) => (
                        <Link
                            key={to}
                            to={to}
                            activeOptions={{ exact: true }}
                            className="text-muted-foreground hover:bg-muted data-[status=active]:bg-primary data-[status=active]:text-primary-foreground inline-flex min-h-11 items-center rounded-md px-4 text-sm font-semibold"
                        >
                            {label}
                        </Link>
                    ))}
                </nav>
            )}
        </div>
    );
}
