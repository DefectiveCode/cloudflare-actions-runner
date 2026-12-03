import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { linkGitHub } from '~/lib/auth-client';
import { useMember } from '~/lib/member';

export function useCanLinkGitHub(): boolean {
    const member = useMember();
    const available = useRouteContext({ strict: false, select: (context) => context.githubAvailable });
    return Boolean(available && member && !member.github);
}

export const useLinkGitHub = () => useMutation({ mutationFn: linkGitHub });

export function LinkGitHub(): ReactNode {
    const link = useLinkGitHub();
    if (!useCanLinkGitHub()) return null;
    return (
        <div className="space-y-2">
            <p className="text-sm">Link your GitHub account to sign in with GitHub.</p>
            {link.error && (
                <p role="alert" className="text-destructive text-sm">
                    {link.error.message}
                </p>
            )}
            <Button variant="outline" className="min-h-11" disabled={link.isPending} onClick={() => link.mutate()}>
                <Icon name="github" size={16} />
                Link your GitHub account
            </Button>
        </div>
    );
}
