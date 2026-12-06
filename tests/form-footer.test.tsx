import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormFooter } from '../app/components/app/form-footer';

test('the status or the error sits inline beside the submit button, and an error replaces the status', () => {
    const saved = renderToStaticMarkup(
        <FormFooter status="Limits saved.">
            <button type="submit">Save limits</button>
        </FormFooter>
    );
    expect(saved).toMatch(/<p role="status"[^>]*>Limits saved\.<\/p><div[^>]*><button type="submit">Save limits<\/button><\/div>/);
    const failed = renderToStaticMarkup(
        <FormFooter status="Limits saved." error="Playground: nothing is sent.">
            <button type="submit">Save limits</button>
        </FormFooter>
    );
    expect(failed).toContain('<p role="alert"');
    expect(failed).not.toContain('Limits saved.');
    expect(failed).toContain('justify-end');
});
