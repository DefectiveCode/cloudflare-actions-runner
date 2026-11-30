import type { z } from 'zod';

export function validatedForm<T>(schema: z.ZodType<T>, form: HTMLFormElement): T | undefined {
    const parsed = schema.safeParse(Object.fromEntries(new FormData(form)));
    if (parsed.success) return parsed.data;
    const [issue] = parsed.error.issues;
    const input = form.elements.namedItem(String(issue?.path[0])) as HTMLInputElement;
    input.setCustomValidity(issue?.message ?? '');
    input.reportValidity();
}
