import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { HealthDetails } from '~/components/dashboard/health-details';
import { HealthStrip } from '~/components/dashboard/health-strip';
import type { Health, Installation } from '~/lib/activity';

export const Route = createFileRoute('/_owner/playground/health')({ ssr: false, component: Playground });

const update = { version: '2.339.0', href: 'https://github.com/actions/runner/releases' };

function mock(now: number) {
    const health: Health = { status: 'verified', lastEventAt: new Date(now - 120_000).toISOString() };
    const installation: Installation = {
        organization: 'example',
        appSlug: 'example-runner',
        repositories: ['example/api', 'example/website'],
        lastJobs: { 'example/api': new Date(now - 3_600_000).toISOString() },
        runnerVersion: '2.338.2',
    };
    return { health, installation, snapshotAt: new Date(now).toISOString() };
}

function Playground(): ReactNode {
    const [data] = useState(() => mock(Date.now()));
    return (
        <Shell>
            <div>
                <p className="eyebrow">Playground</p>
                <h1 className="text-3xl font-semibold tracking-tight">Runner version out of date</h1>
                <p className="text-muted-foreground mt-1 text-sm">Mock data only. Nothing checks for new releases yet.</p>
            </div>
            <h2 className="text-xl font-semibold">Dashboard strip</h2>
            <HealthStrip {...data} update={update} />
            <h2 className="text-xl font-semibold">Health page</h2>
            <HealthDetails {...data} update={update} />
        </Shell>
    );
}
