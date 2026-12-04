import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { Shell } from '~/components/app/shell';
import { HealthDetails } from '~/components/dashboard/health-details';
import { HealthStrip } from '~/components/dashboard/health-strip';
import type { Health, Installation } from '~/lib/activity';

export const Route = createFileRoute('/_owner/playground/health')({ ssr: false, component: Playground });

const scenarios = [
    { state: 'current', download: null },
    { state: 'behind', download: null },
    { state: 'downloading', download: null },
    { state: 'downloading', download: { version: '2.339.0', downloaded: false } },
    { state: 'unsupported', download: null },
] as const;

function mock(now: number) {
    const health: Health = { status: 'verified', lastEventAt: new Date(now - 120_000).toISOString() };
    const installation: Installation = {
        organization: 'example',
        appSlug: 'example-runner',
        repositories: ['example/api', 'example/website'],
        lastJobs: { 'example/api': new Date(now - 3_600_000).toISOString() },
        update: null,
        runnerVersion: '2.338.2',
        runnerDownload: null,
        runnerSupport: { state: 'behind', latest: '2.339.0', deadline: new Date(now + 30 * 86_400_000).toISOString() },
    };
    return { health, installation, snapshotAt: new Date(now).toISOString() };
}

function Playground(): ReactNode {
    const [data] = useState(() => mock(Date.now()));
    return (
        <Shell>
            <div>
                <p className="eyebrow">Playground</p>
                <h1 className="page-title">Runner version states</h1>
                <p className="text-muted-foreground mt-1 text-sm">Mock data only.</p>
            </div>
            <h2 className="text-xl font-semibold">Dashboard strip</h2>
            {scenarios.map(({ state, download }) => (
                <HealthStrip
                    key={`${state} ${download?.downloaded}`}
                    {...data}
                    installation={{
                        ...data.installation,
                        runnerDownload: download,
                        runnerSupport: { ...data.installation.runnerSupport!, state, download: '2.339.0' },
                    }}
                />
            ))}
            <h2 className="text-xl font-semibold">Health page</h2>
            <HealthDetails {...data} />
        </Shell>
    );
}
