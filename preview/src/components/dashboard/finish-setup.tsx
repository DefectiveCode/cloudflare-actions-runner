import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { Help } from '~/components/dashboard/job-field';
import { External } from '~/components/dashboard/setup-steps';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { saveOnboarding } from '~/lib/onboarding';
import { snapshotQuery } from '~/lib/snapshot';
import type { Snapshot } from '~/lib/activity';

const workerName = 'cloudflare-actions-runner';

const steps: ReactNode[] = [
    <External href="https://dash.cloudflare.com/">Open the Cloudflare dashboard</External>,
    <>
        Go to <b>Workers &amp; Pages</b> and choose <code className="font-mono wrap-anywhere">{workerName}</code>.
    </>,
    <>
        Open <b>Settings</b>, then <b>Variables and Secrets</b>.
    </>,
    <>
        Add <code className="font-mono">OWNER_KEY</code> with type <b>Secret</b>. Add <code className="font-mono">APP_SECRET_KEY</code> the same way
        if it is missing.
    </>,
    <>
        Select <b>Deploy</b>.
    </>,
    <>Reload this page.</>,
];

export function FinishSetup({ snapshot }: { snapshot: Snapshot }): ReactNode {
    const { onboarding, installation, snapshotAt } = snapshot;
    const queryClient = useQueryClient();

    function restoreKey(): void {
        saveOnboarding({ ...onboarding, ownerKeySet: true });
        queryClient.invalidateQueries({ queryKey: snapshotQuery().queryKey });
    }

    return (
        <Shell signedIn={false}>
            <div className="pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Finish setup in Cloudflare</h1>
                <p className="text-muted-foreground mt-2 text-sm">
                    This installation has no owner key yet, so nobody can sign in.
                    <Help field="why there is no field for the key">
                        Letting the first visitor set the key would let anyone who finds this URL claim your runners.
                    </Help>
                </p>
            </div>
            <HealthStrip
                health={{ status: 'needs_setup', lastEventAt: null }}
                installation={{ ...installation, repositories: [] }}
                snapshotAt={snapshotAt}
                statusHelp="OWNER_KEY is not set on this Worker."
            />
            <Card className="max-w-2xl py-5">
                <CardContent className="space-y-4 px-4 sm:px-5">
                    <ol className="space-y-1">
                        {steps.map((step, index) => (
                            <li key={index} className="flex gap-3">
                                <span
                                    aria-hidden="true"
                                    className="bg-muted text-muted-foreground mt-2 grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold"
                                >
                                    {index + 1}
                                </span>
                                <div className="min-w-0 self-center py-2 text-sm leading-6 [&>a]:-my-2.5">{step}</div>
                            </li>
                        ))}
                    </ol>
                    <p className="border-t pt-3 text-sm">
                        Need keys?
                        <Button asChild variant="link" className="min-h-11 px-1.5">
                            <Link to="/deploy">Generate them on the setup page</Link>
                        </Button>
                    </p>
                </CardContent>
            </Card>
            <Button variant="ghost" className="text-muted-foreground min-h-11" onClick={restoreKey}>
                Preview: key added
            </Button>
        </Shell>
    );
}
