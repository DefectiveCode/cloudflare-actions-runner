import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { artifactPath } from '~/lib/graph';
import { fileSize, shortDate } from '~/lib/jobs';
import { runArtifactsQuery } from '~/lib/run-graph';

type ArtifactsProps = { repoId: number; runId: number; attempt: number; completed: boolean };

export function Artifacts({ repoId, runId, attempt, completed }: ArtifactsProps): ReactNode {
    const { data, error } = useQuery(runArtifactsQuery(repoId, runId, attempt, completed));
    return (
        <Card role="region" aria-labelledby="artifacts-title" className="gap-2 py-4 shadow-none">
            <CardContent className="px-4">
                <h2 id="artifacts-title" className="mb-1 font-semibold">
                    Artifacts
                </h2>
                {data?.length ? (
                    <ul className="divide-y">
                        {data.map((artifact) => (
                            <li key={artifact.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                                <span className="min-w-0 flex-1 wrap-anywhere">{artifact.name}</span>
                                <span className="text-muted-foreground text-xs tabular-nums">
                                    {fileSize(artifact.bytes)}
                                    {artifact.expired ? ' · Expired' : artifact.expiresAt && ` · Expires ${shortDate(artifact.expiresAt)}`}
                                </span>
                                {!artifact.expired && (
                                    <Button asChild variant="outline" size="sm">
                                        <a href={artifactPath(repoId, artifact.id)} aria-label={`Download ${artifact.name}`}>
                                            Download
                                        </a>
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p role="status" className="text-muted-foreground text-sm">
                        {data ? 'This run has no artifacts.' : error ? error.message : 'Loading artifacts…'}
                    </p>
                )}
            </CardContent>
        </Card>
    );
}
