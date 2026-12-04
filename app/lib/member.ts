import { redirect, useRouteContext } from '@tanstack/react-router';
import type { Member } from './team';

export const useMember = (): Member | undefined => useRouteContext({ strict: false, select: (context) => context.member });

export const useIsAdmin = () => useMember()?.role === 'admin';

export function adminOnly({ context }: { context: { member: Member } }): void {
    if (context.member.role !== 'admin') throw redirect({ to: '/' });
}
