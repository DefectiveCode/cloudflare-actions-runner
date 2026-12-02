import type { ReactNode } from 'react';
import { CopyButton } from '~/components/app/copy-button';

export function CopyCommand({ value }: { value: string }): ReactNode {
    return (
        <div className="bg-night flex flex-wrap items-center justify-end gap-2 rounded-lg p-3 text-white">
            <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                <code>{value}</code>
            </pre>
            <CopyButton value={value} variant="ghost" className="text-white hover:bg-white/15 hover:text-white" />
        </div>
    );
}
