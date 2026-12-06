import { useState, type ReactNode } from 'react';
import { QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { Collapsible } from 'radix-ui';
import { Button } from '~/components/ui/button';
import { fixtureClient, type Answers } from '~/lib/playground/client';

export function Fixtures({
    answers = [],
    fallback,
    children,
}: {
    answers?: Answers;
    fallback?: (key: QueryKey) => unknown;
    children: ReactNode;
}): ReactNode {
    const [client] = useState(() => fixtureClient(answers, fallback));
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function githubLookups(key: QueryKey) {
    if (key[0] !== 'github-organization') return;
    if (key[1] === 'acme') return { state: 'found', login: 'acme', name: 'Acme', avatar: '/defective-code-mark.png' };
    return { state: key[1] === 'octocat' ? 'user' : 'missing' };
}

export function Specimen({ title, note, children }: { title: string; note?: string; children: ReactNode }): ReactNode {
    return (
        <div data-specimen={title} className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {note && <p className="text-muted-foreground text-xs wrap-anywhere">{note}</p>}
            <div data-specimen-body className="space-y-2 overflow-x-auto">
                {children}
            </div>
        </div>
    );
}

export function Reveal({ label, children }: { label: string; children: ReactNode }): ReactNode {
    const [open, setOpen] = useState(false);
    return (
        <Collapsible.Root open={open} onOpenChange={setOpen} className="space-y-2">
            <Collapsible.Trigger asChild>
                <Button variant="outline" size="sm">
                    {open ? 'Hide' : 'Show'} {label}
                </Button>
            </Collapsible.Trigger>
            <Collapsible.Content forceMount className="data-[state=closed]:hidden">
                {children}
            </Collapsible.Content>
        </Collapsible.Root>
    );
}
