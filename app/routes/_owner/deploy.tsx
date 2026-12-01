import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { SectionCard } from '~/components/app/section-card';
import { Shell } from '~/components/app/shell';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';

export const Route = createFileRoute('/_owner/deploy')({ component: Deploy });

const deployUrl = 'https://deploy.workers.cloudflare.com/?url=https://github.com/DefectiveCode/cloudflare-actions-runner';

const needs = ['A Cloudflare Workers Paid plan', 'A GitHub organization where you can create a GitHub App', 'About 5 minutes'];

const creates = ['One Worker', 'One Durable Object with its SQLite storage', 'A container application for your runners'];

const next = [
    'Cloudflare clones the repository and deploys it. There are no keys to enter.',
    'Open your Worker URL.',
    "Paste the one-time setup code from your Worker's logs and choose a password.",
];

function Checklist({ items }: { items: string[] }): ReactNode {
    return (
        <ul className="space-y-2 text-sm">
            {items.map((item) => (
                <li key={item} className="flex items-baseline gap-2.5">
                    <Icon name="check" size={12} className="text-success shrink-0" />
                    {item}
                </li>
            ))}
        </ul>
    );
}

function Deploy(): ReactNode {
    return (
        <Shell>
            <div className="pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Before you deploy</h1>
                <p className="text-muted-foreground mt-2 text-sm">Run GitHub Actions jobs in your own Cloudflare account.</p>
            </div>
            <div className="grid gap-4 sm:gap-5 md:grid-cols-2">
                <SectionCard title="What you need">
                    <Checklist items={needs} />
                </SectionCard>
                <SectionCard title="What the deploy creates">
                    <Checklist items={creates} />
                    <p className="text-muted-foreground text-sm">All in your Cloudflare account. Nothing is created in Defective Code's account.</p>
                </SectionCard>
            </div>
            <Button asChild variant="brand" className="min-h-11 w-full px-6 sm:w-auto">
                <a href={deployUrl} target="_blank" rel="noopener">
                    Deploy to Cloudflare
                    <Icon name="arrow-up-right-from-square" size={12} />
                </a>
            </Button>
            <SectionCard title="What happens next">
                <ol className="list-decimal space-y-2 ps-5 text-sm">
                    {next.map((item) => (
                        <li key={item}>{item}</li>
                    ))}
                </ol>
            </SectionCard>
        </Shell>
    );
}
