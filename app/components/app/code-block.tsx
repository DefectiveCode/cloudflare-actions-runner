import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CopyButton } from '~/components/app/copy-button';
import type { CodeLanguage } from '~/lib/highlight';
import { cn } from '~/lib/utils';

export function CodeBlock({ code, lang, title }: { code: string; lang: CodeLanguage; title?: string }): ReactNode {
    const { data: lines } = useQuery({
        queryKey: ['highlight', lang, code],
        queryFn: () => import('~/lib/highlight').then(({ highlight }) => highlight(code, lang)),
        staleTime: Infinity,
    });
    const copy = <CopyButton key={code} value={code} variant="ghost" className="ms-auto text-white hover:bg-white/15 hover:text-white" />;
    return (
        <div className="bg-night overflow-hidden rounded-lg text-white">
            {title && (
                <div className="flex flex-wrap items-center gap-2 border-b border-white/15 py-1 ps-3 pe-1">
                    <p className="min-w-0 font-mono text-xs wrap-anywhere text-white/80">{title}</p>
                    {copy}
                </div>
            )}
            <div className={cn('flex flex-wrap items-center gap-2 p-3', !title && 'py-1 pe-1')}>
                <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                    <code data-language={lang}>
                        {lines
                            ? lines.map((line, row) => (
                                  <span key={row}>
                                      {row > 0 && '\n'}
                                      {line.map(({ content, color, offset }) => (
                                          <span key={offset} style={{ color }}>
                                              {content}
                                          </span>
                                      ))}
                                  </span>
                              ))
                            : code}
                    </code>
                </pre>
                {!title && copy}
            </div>
        </div>
    );
}
