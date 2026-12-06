import type { ReactNode } from 'react';

export function FormFooter({ status, error, children }: { status?: string; error?: string; children: ReactNode }): ReactNode {
    return (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 pt-1">
            {error && (
                <p role="alert" className="text-destructive text-sm wrap-anywhere">
                    {error}
                </p>
            )}
            <p role="status" className="text-success text-sm wrap-anywhere empty:hidden">
                {error ? null : status}
            </p>
            <div className="flex flex-wrap justify-end gap-2">{children}</div>
        </div>
    );
}
