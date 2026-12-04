import { createHighlighterCoreSync, type ThemeRegistration } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import shellscript from '@shikijs/langs/shellscript';
import yaml from '@shikijs/langs/yaml';

const colours = (foreground: string, ...scope: string[]) => ({ scope, settings: { foreground } });

const theme: ThemeRegistration = {
    name: 'runner-night',
    type: 'dark',
    colors: { 'editor.background': '#22252b', 'editor.foreground': '#f4f3ef' },
    settings: [
        colours('#9aa1ab', 'comment'),
        colours('#9fd8b6', 'string'),
        colours('#f4f3ef', 'string.unquoted.argument'),
        colours('#ff9d94', 'entity.name.tag', 'entity.name.command', 'entity.name.function', 'support.function'),
        colours('#f2c477', 'constant', 'constant.other.option', 'string.unquoted.argument constant.other.option'),
        colours('#a9c7e8', 'keyword', 'storage', 'variable'),
    ],
};

const highlighter = createHighlighterCoreSync({ themes: [theme], langs: [yaml, shellscript], engine: createJavaScriptRegexEngine() });

export type CodeLanguage = 'yaml' | 'shellscript';

export const highlight = (code: string, lang: CodeLanguage) => highlighter.codeToTokensBase(code, { lang, theme: 'runner-night' });
