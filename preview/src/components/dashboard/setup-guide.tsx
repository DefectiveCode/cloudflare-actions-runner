import { useState, type ReactNode } from 'react';
import { HealthStrip } from '~/components/dashboard/health-strip';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { cn } from '~/lib/utils';
import type { Installation } from '~/lib/activity';

const line = 'runs-on: cloudflare=${{ github.run_id }}/runner=2cpu-linux-x64';

const checklist = [
    ['Deployed', true],
    ['GitHub App installed', true],
    ['First job', false],
] as const;

export function SetupGuide({ installation, snapshotAt }: { installation: Installation; snapshotAt: string }): ReactNode {
    const [copied, setCopied] = useState(false);
    return (
        <>
            <div className="pb-1">
                <h1 className="text-4xl font-semibold tracking-tight">Run your first job</h1>
                <p className="text-muted-foreground mt-2 text-sm">Point one workflow job at this installation to confirm everything works.</p>
            </div>
            <HealthStrip health={{ status: 'connected', lastEventAt: null }} installation={installation} snapshotAt={snapshotAt} />
            <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1.6fr_1fr]">
                <Card className="min-w-0 gap-4 py-5">
                    <CardHeader className="px-4 sm:px-5">
                        <CardTitle className="text-xl">
                            <h2>Add this line to a workflow job</h2>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 px-4 sm:px-5">
                        <div className="bg-night flex flex-wrap items-center justify-end gap-2 rounded-lg p-3 text-white">
                            <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                                <code>{line}</code>
                            </pre>
                            <Button
                                variant="ghost"
                                className="min-h-10 text-white hover:bg-white/15 hover:text-white"
                                onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(true))}
                            >
                                <Icon name={copied ? 'check' : 'copy'} size={14} />
                                <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
                            </Button>
                        </div>
                        <Button asChild variant="brand" className="min-h-11">
                            <a
                                href={`https://github.com/${installation.repositories[0]}/actions/workflows/runner-test.yml`}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                Run test workflow
                                <Icon name="arrow-up-right-from-square" size={14} />
                            </a>
                        </Button>
                    </CardContent>
                </Card>
                <Card className="min-w-0 gap-4 py-5">
                    <CardHeader className="px-4 sm:px-5">
                        <CardTitle className="text-xl">
                            <h2>Checklist</h2>
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 sm:px-5">
                        <ol className="divide-y">
                            {checklist.map(([step, done], index) => (
                                <li key={step} className="flex items-center gap-3 py-3 text-sm">
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
                                            done ? 'bg-success-surface text-success' : 'bg-muted text-muted-foreground'
                                        )}
                                    >
                                        {done ? <Icon name="check" size={12} /> : index + 1}
                                    </span>
                                    <span className="flex-1 font-medium">{step}</span>
                                    <span className="text-muted-foreground text-xs">{done ? 'Done' : '⏳ Waiting'}</span>
                                </li>
                            ))}
                        </ol>
                    </CardContent>
                </Card>
            </div>
        </>
    );
}
