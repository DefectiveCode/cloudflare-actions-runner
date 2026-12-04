import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { SectionCard } from '~/components/app/section-card';
import { Shell } from '~/components/app/shell';
import { Button } from '~/components/ui/button';

type LinkPageProps = {
    title: string;
    question: string | null;
    action: string;
    done: string;
    invalid: string;
    perform: () => Promise<boolean>;
};

export function LinkPage({ title, question, action, done, invalid, perform }: LinkPageProps): ReactNode {
    const mutation = useMutation({ mutationFn: perform });
    const finished = mutation.data === true;
    const refused = question === null || mutation.data === false;
    return (
        <Shell signedIn={false}>
            <div className="max-w-xl space-y-4">
                <h1 className="page-title">{title}</h1>
                <SectionCard title={finished ? 'Done' : refused ? 'This link does not work' : 'Confirm'}>
                    <p role="status" className="text-sm wrap-anywhere">
                        {finished ? done : refused ? invalid : question}
                    </p>
                    {mutation.error && (
                        <p role="alert" className="text-destructive text-sm">
                            {mutation.error.message}
                        </p>
                    )}
                    {!finished && !refused && (
                        <Button className="min-h-11" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
                            {action}
                        </Button>
                    )}
                </SectionCard>
            </div>
        </Shell>
    );
}
