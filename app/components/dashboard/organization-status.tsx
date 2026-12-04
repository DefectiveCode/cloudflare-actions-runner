import type { ReactNode } from 'react';
import { Person } from '~/components/app/person';
import { loginPattern, type OrganizationLookup } from '~/lib/github-account';

export type OrganizationState = { login: string; checking: boolean; result?: OrganizationLookup; error: Error | null };

function Problem({ children }: { children: ReactNode }): ReactNode {
    return <p className="text-destructive text-sm">{children}</p>;
}

function Status({ login, checking, result, error }: OrganizationState): ReactNode {
    if (!login) return null;
    if (!loginPattern.test(login)) return <Problem>Enter the organization login, as it appears in its GitHub URL.</Problem>;
    if (checking) return <p className="text-muted-foreground text-sm">Looking up {login}…</p>;
    if (error) return <Problem>{error.message}</Problem>;
    if (result?.state === 'missing') return <Problem>Organization not found</Problem>;
    if (result?.state === 'user') return <Problem>That's a user account — choose Personal account</Problem>;
    return result && <Person name={result.name} image={result.avatar} detail={result.login} />;
}

export function OrganizationStatus(state: OrganizationState): ReactNode {
    return (
        <div role="status" aria-live="polite">
            <Status {...state} />
        </div>
    );
}
