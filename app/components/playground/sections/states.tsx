import { useState, type ReactNode } from 'react';
import { ErrorComponent } from '@tanstack/react-router';
import { CodeBlock } from '~/components/app/code-block';
import { CopyButton } from '~/components/app/copy-button';
import { Field } from '~/components/app/field';
import { GitHubLink, PullRequestLink, RepositoryLink } from '~/components/app/github-link';
import { GitHubSignIn } from '~/components/app/github-sign-in';
import { Person } from '~/components/app/person';
import { RouteError } from '~/components/app/route-error';
import { Segmented } from '~/components/app/segmented';
import { Artifacts } from '~/components/dashboard/artifacts';
import { External } from '~/components/dashboard/external';
import { DashboardSkeleton, GraphSkeleton, HealthSkeleton, LogSkeleton, RunHeaderSkeleton, RunSkeleton } from '~/components/dashboard/skeletons';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Fixtures, Reveal, Specimen } from '~/components/playground/kit';
import { longRepository, longTitle, unbroken } from '~/lib/playground/names';
import { artifacts } from '~/lib/playground/run';

const skeletons = [
    ['Dashboard', <DashboardSkeleton />],
    ['Health', <HealthSkeleton />],
    ['Run', <RunSkeleton selected={false} />],
    ['Run with a job selected', <RunSkeleton selected />],
    [
        'Run header',
        <Card className="py-0">
            <RunHeaderSkeleton />
        </Card>,
    ],
    ['Graph', <GraphSkeleton />],
    ['Log', <LogSkeleton />],
] as const;

export function LoadingSection(): ReactNode {
    const [updating, setUpdating] = useState(false);
    return (
        <>
            {skeletons.map(([title, skeleton]) => (
                <Specimen key={title} title={`Skeleton: ${title}`}>
                    <Reveal label="skeleton">{skeleton}</Reveal>
                </Specimen>
            ))}
            <Specimen title="Route error">
                <ErrorComponent error={new Error('The installation could not be read.')} />
            </Specimen>
            <Specimen title="Route error while updating" note="While mounted it retries this route every ten seconds.">
                <Button variant="outline" size="sm" onClick={() => setUpdating(!updating)}>
                    {updating ? 'Unmount' : 'Mount'} the Updating… state
                </Button>
                {updating && <RouteError error={new Error('The RPC receiver does not implement the method "board".')} reset={() => {}} />}
            </Specimen>
        </>
    );
}

export function BasicsSection(): ReactNode {
    const [choice, setChoice] = useState<'one' | 'two' | 'three'>('one');
    return (
        <>
            <Specimen title="Artifacts menu: some, loading">
                <div className="flex gap-2">
                    <Fixtures answers={[[['run-artifacts', 1, 1, 1, true], artifacts]]}>
                        <Artifacts repoId={1} runId={1} attempt={1} completed />
                    </Fixtures>
                    <Fixtures>
                        <Artifacts repoId={1} runId={1} attempt={1} completed />
                    </Fixtures>
                </div>
            </Specimen>
            <Specimen title="Links">
                <div className="flex min-w-0 flex-col items-start gap-1 text-sm">
                    <RepositoryLink repository={longRepository} />
                    <div className="w-48 overflow-hidden">
                        <PullRequestLink repository={longRepository} number={1234567} title={longTitle} truncate />
                    </div>
                    <GitHubLink href="https://github.com">{unbroken}</GitHubLink>
                    <External href="https://github.com">External link button with a long label that has to wrap on a phone</External>
                </div>
            </Specimen>
            <Specimen title="Code blocks and copy">
                <CodeBlock lang="yaml" title=".github/workflows/ci.yml" code={`runs-on: cloudflare=\${{ github.run_id }}/runner=standard-2`} />
                <CodeBlock lang="bash" code={`npx wrangler containers delete ${unbroken}`} />
                <CopyButton value="copied" variant="outline" />
            </Specimen>
            <Specimen title="Field: help, hint, error, long values">
                <div className="grid gap-4 sm:grid-cols-2">
                    <Field name="playground-plain" label="Plain" hint="A hint under the field." />
                    <Field name="playground-help" label="With help" help="Help text in a tooltip." defaultValue={unbroken} />
                    <Field name="playground-error" label="With an error" error="Enter a domain, such as runners.example.com." defaultValue="nope" />
                </div>
            </Specimen>
            <Specimen title="People">
                <Person name="Ada Lovelace" image="/defective-code-mark.png" detail="ada" />
                <Person name={unbroken} image={null} />
            </Specimen>
            <Specimen title="Segmented control and GitHub sign-in error">
                <Segmented
                    label="Playground choice"
                    value={choice}
                    options={[
                        ['one', 'One'],
                        ['two', 'Two'],
                        ['three', 'A much longer third option label'],
                    ]}
                    onChange={setChoice}
                    className="w-fit max-w-full"
                />
                <Fixtures>
                    <GitHubSignIn failure="That GitHub account has not been invited." />
                </Fixtures>
            </Specimen>
        </>
    );
}
