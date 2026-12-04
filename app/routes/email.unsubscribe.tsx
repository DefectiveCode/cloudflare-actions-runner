import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { LinkPage } from '~/components/email/link-page';
import { reportNames } from '~/lib/email';
import { getEmailLink, unsubscribeReports } from '~/lib/email-actions';

export const Route = createFileRoute('/email/unsubscribe')({
    validateSearch: z.object({ token: z.string().catch('') }),
    loaderDeps: ({ search }) => search,
    loader: ({ deps }) => getEmailLink({ data: { purpose: 'unsubscribe', token: deps.token } }),
    component: Unsubscribe,
});

function Unsubscribe(): ReactNode {
    const link = Route.useLoaderData();
    const { token } = Route.useSearch();
    const unsubscribe = useServerFn(unsubscribeReports);
    return (
        <LinkPage
            title="Unsubscribe"
            question={link && `Stop sending “${reportNames[link.type!]}” to ${link.address}?`}
            action="Unsubscribe"
            done="You will not get these emails again. You can turn them back on from the Settings page."
            invalid="Sign in and change your emails on the Settings page instead."
            perform={() => unsubscribe({ data: { token } })}
        />
    );
}
