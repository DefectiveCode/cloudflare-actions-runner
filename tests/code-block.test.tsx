import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CodeBlock } from '../app/components/app/code-block';

const html = (lang: 'yaml' | 'bash', code: string) => renderToStaticMarkup(<CodeBlock lang={lang} code={code} />);

test('keys, commands and options are coloured and the code reads back unchanged', () => {
    const yaml = html('yaml', 'runs-on: cloudflare=1/runner=standard-2');
    expect(yaml).toContain('<span class="text-[#ff9d94]">runs-on</span>');
    expect(yaml).not.toContain('text-[#f2c477]');
    const bash = html('bash', 'gh repo delete <OWNER> -y');
    expect(bash).toContain('<span class="text-[#ff9d94]">gh</span>');
    expect(bash).toContain('text-[#f2c477]');
    const code = bash.match(/<code[^>]*>(.*)<\/code>/s)![1].replace(/<[^>]+>/g, '');
    expect(code).toBe('gh repo delete &lt;OWNER&gt; -y');
});
