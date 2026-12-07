import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormFooter } from '../app/components/app/form-footer';

test('the footer holds only the buttons and, when the submit failed, the error inline beside them', () => {
    const idle = renderToStaticMarkup(
        <FormFooter>
            <button type="submit">Save limits</button>
        </FormFooter>
    );
    expect(idle).not.toContain('role=');
    expect(idle).toContain('<button type="submit">Save limits</button>');
    const failed = renderToStaticMarkup(
        <FormFooter error="Playground: nothing is sent.">
            <button type="submit">Save limits</button>
        </FormFooter>
    );
    expect(failed).toMatch(/<p role="alert"[^>]*>Playground: nothing is sent\.<\/p><div[^>]*><button/);
    expect(failed).toContain('justify-end');
});
