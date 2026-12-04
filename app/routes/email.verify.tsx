import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { LinkPage } from '~/components/email/link-page';
import { confirmReportAddress, getEmailLink } from '~/lib/email-actions';

export const Route = createFileRoute('/email/verify')({
    validateSearch: z.object({ token: z.string().catch('') }),
    loaderDeps: ({ search }) => search,
    loader: ({ deps }) => getEmailLink({ data: { purpose: 'verify', token: deps.token } }),
    component: Verify,
});

function Verify(): ReactNode {
    const link = Route.useLoaderData();
    const { token } = Route.useSearch();
    const confirm = useServerFn(confirmReportAddress);
    return (
        <LinkPage
            title="Email for reports"
            question={link && `Send reports from this installation to ${link.address}?`}
            action="Confirm this address"
            done="This address is confirmed. Choose which reports to receive on the Settings page."
            invalid="It has expired or the address has changed. Save your email on the Settings page to get a new link."
            perform={() => confirm({ data: { token } })}
        />
    );
}
