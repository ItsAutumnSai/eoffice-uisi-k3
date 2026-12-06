// Request validation with Zod. Every failure becomes a 400 with the first issue's message,
// written in Indonesian like the rest of the API.
import { z } from 'zod';
import { HttpError } from './errors.ts';

export { z };

const missing = (input: unknown) => input === undefined || input === null;

/** Parses a request body or query; throws 400 with the first problem found. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? 'Data tidak valid');
  return result.data;
}

/** Turns null into undefined, so "absent" and "null" both mean "not given". */
export const absent = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((v): z.output<T> | undefined => v ?? undefined);

/** A positive integer id. `field` names it in the error ("category_id wajib diisi"). */
export const id = (field: string, { missingMessage = `${field} wajib diisi`, invalidMessage = `${field} tidak valid` } = {}) =>
  z.number({ error: (iss) => (missing(iss.input) ? missingMessage : invalidMessage) })
    .int(invalidMessage)
    .positive(invalidMessage);

/** Trimmed, non-empty text with a maximum length (admin forms). */
export const text = (label: string, max: number) =>
  z.string({ error: (iss) => (missing(iss.input) ? `${label} wajib diisi` : `${label} tidak valid`) })
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(max, `${label} maksimal ${max} karakter`);

/** limit/offset query parameters: invalid values fall back to the defaults. */
export const paging = z.object({
  limit: z.coerce.number().int().catch(50).transform((n) => Math.min(Math.max(n || 50, 1), 100)),
  offset: z.coerce.number().int().catch(0).transform((n) => Math.max(n, 0)),
});
