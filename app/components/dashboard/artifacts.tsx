import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { artifactPath, type Artifact } from '~/lib/graph';
import { useDates } from '~/lib/dates';
import { runArtifactsQuery } from '~/lib/run-graph';
import { fileSize } from '~/lib/format';

type ArtifactsProps = { repoId: number; runId: number; attempt: number; completed: boolean };

function Entry({ artifact }: { artifact: Artifact }): ReactNode {
    const { shortDate } = useDates();
    return (
        <>
            <Icon name="download" size={12} />
            <span className="min-w-0 flex-1 wrap-anywhere">{artifact.name}</span>
            <span className="text-muted-foreground text-xs tabular-nums">
                {fileSize(artifact.bytes)}
                {artifact.expired ? ' · Expired' : artifact.expiresAt && ` · Expires ${shortDate(artifact.expiresAt)}`}
            </span>
        </>
    );
}

export function Artifacts({ repoId, runId, attempt, completed }: ArtifactsProps): ReactNode {
    const { data, error } = useQuery(runArtifactsQuery(repoId, runId, attempt, completed));
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                    Artifacts
                    <Badge variant="secondary" className="min-w-7 tabular-nums">
                        {data?.length ?? '–'}
                    </Badge>
                    <Icon name="chevron-down" size={10} />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-w-[calc(100vw-2rem)] min-w-72">
                {data?.length ? (
                    data.map((artifact) =>
                        artifact.expired ? (
                            <DropdownMenuItem key={artifact.id} disabled className="min-h-10 gap-3">
                                <Entry artifact={artifact} />
                            </DropdownMenuItem>
                        ) : (
                            <DropdownMenuItem key={artifact.id} asChild className="min-h-10 cursor-pointer gap-3">
                                <a href={artifactPath(repoId, artifact.id)}>
                                    <Entry artifact={artifact} />
                                </a>
                            </DropdownMenuItem>
                        )
                    )
                ) : (
                    <DropdownMenuItem disabled className="min-h-10">
                        {data ? 'This run has no artifacts.' : error ? error.message : 'Loading artifacts…'}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
