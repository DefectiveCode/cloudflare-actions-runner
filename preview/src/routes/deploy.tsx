import { useState, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { CopyButton } from '~/components/app/copy-button';
import { Shell } from '~/components/app/shell';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';

export const Route = createFileRoute('/deploy')({ component: Deploy });

const deployUrl = 'https://deploy.workers.cloudflare.com/?url=https://github.com/DefectiveCode/cloudflare-actions-runner';

const needs = ['A Cloudflare Workers Paid plan', 'A GitHub account or organization where you can create a GitHub App', 'About 5 minutes'];

const creates = ['One Worker', 'One Durable Object with its SQLite storage', 'A container application for your runners'];

const keys = [
    ['OWNER_KEY', "The password you'll sign in with."],
    ['APP_SECRET_KEY', "Encrypts your GitHub App credentials; you won't need it again."],
] as const;

const next = [
    'Cloudflare clones the repository and asks for the two keys.',
    'The deploy finishes and shows your Worker URL.',
    'Open that URL and sign in.',
];

function generateKey(): string {
    return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactNode {
    return (
        <Card className="gap-4 py-5">
            <CardHeader className="px-4 sm:px-5">
                <CardTitle className="text-xl">
                    <h2>{title}</h2>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 px-4 sm:px-5">{children}</CardContent>
        </Card>
    );
}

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
    const [values, setValues] = useState<Record<(typeof keys)[number][0], string> | null>(null);
    return (
        <Shell signedIn={false}>
            <div className="pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Before you deploy</h1>
                <p className="text-muted-foreground mt-2 text-sm">Run GitHub Actions jobs in your own Cloudflare account.</p>
            </div>
            <div className="grid gap-4 sm:gap-5 md:grid-cols-2">
                <Section title="What you need">
                    <Checklist items={needs} />
                </Section>
                <Section title="What the deploy creates">
                    <Checklist items={creates} />
                    <p className="text-muted-foreground text-sm">All in your Cloudflare account. Nothing is created in Defective Code's account.</p>
                </Section>
            </div>
            <Section title="Your two keys">
                <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={values !== null}
                    onClick={() => setValues({ OWNER_KEY: generateKey(), APP_SECRET_KEY: generateKey() })}
                >
                    Generate keys
                </Button>
                {values &&
                    keys.map(([name, purpose]) => (
                        <div key={name} className="space-y-1.5">
                            <Label htmlFor={name} className="font-mono">
                                {name}
                            </Label>
                            <p id={`${name}-purpose`} className="text-muted-foreground text-sm">
                                {purpose}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <Input
                                    id={name}
                                    readOnly
                                    value={values[name]}
                                    aria-describedby={`${name}-purpose`}
                                    onFocus={(event) => event.target.select()}
                                    className="h-11 min-w-0 flex-1 basis-56 font-mono"
                                />
                                <CopyButton value={values[name]} name={name} variant="outline" />
                            </div>
                        </div>
                    ))}
                <p className="text-sm">Generated in your browser and never sent anywhere. Save OWNER_KEY in your password manager.</p>
            </Section>
            <Button asChild variant="brand" className="min-h-11 w-full px-6 sm:w-auto">
                <a href={deployUrl} target="_blank" rel="noopener">
                    Deploy to Cloudflare
                    <Icon name="arrow-up-right-from-square" size={12} />
                </a>
            </Button>
            <Section title="What happens next">
                <ol className="list-decimal space-y-2 ps-5 text-sm">
                    {next.map((item) => (
                        <li key={item}>{item}</li>
                    ))}
                </ol>
            </Section>
        </Shell>
    );
}
