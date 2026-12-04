import type { ReactNode } from 'react';
import bash from '@speed-highlight/core/languages/bash.js';
import yaml from '@speed-highlight/core/languages/yaml.js';
import { tokenizeWith, type ShjToken } from '@speed-highlight/core/tokenize';
import { CopyButton } from '~/components/app/copy-button';
import { cn } from '~/lib/utils';

const grammars = { yaml, bash };

type CodeLanguage = keyof typeof grammars;

const shared: Partial<Record<ShjToken, string>> = {
    cmnt: 'text-[#9aa1ab]',
    str: 'text-[#9fd8b6]',
    var: 'text-[#ff9d94]',
    func: 'text-[#ff9d94]',
    bool: 'text-[#f2c477]',
    type: 'text-[#a9c7e8]',
    oper: 'text-[#c9ced6]',
};

const colours: Record<CodeLanguage, typeof shared> = { yaml: shared, bash: { ...shared, kwd: 'text-[#f2c477]', num: 'text-[#f2c477]' } };

function highlighted(code: string, lang: CodeLanguage): ReactNode[] {
    const parts: ReactNode[] = [];
    tokenizeWith(code, grammars[lang], (text, token) => {
        parts.push(
            <span key={parts.length} className={token && colours[lang][token]}>
                {text}
            </span>
        );
    });
    return parts;
}

export function CodeBlock({ code, lang, title }: { code: string; lang: CodeLanguage; title?: string }): ReactNode {
    const copy = <CopyButton key={code} value={code} variant="ghost" className="ms-auto text-white hover:bg-white/15 hover:text-white" />;
    return (
        <div className="bg-night overflow-hidden rounded-lg text-white">
            {title && (
                <div className="flex flex-wrap items-center gap-2 border-b border-white/15 py-1 ps-3 pe-1">
                    <p className="min-w-0 flex-1 font-mono text-xs wrap-anywhere text-white/80">{title}</p>
                    {copy}
                </div>
            )}
            <div className={cn('flex flex-wrap items-center gap-2 p-3', !title && 'py-1 pe-1')}>
                <pre className="min-w-0 grow basis-64 font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
                    <code data-language={lang}>{highlighted(code, lang)}</code>
                </pre>
                {!title && copy}
            </div>
        </div>
    );
}
