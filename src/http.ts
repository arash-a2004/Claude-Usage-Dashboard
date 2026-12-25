import type { Context } from 'hono';
import type { ZodType } from 'zod';

/** An error whose status and message are safe to send to the client. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseWith<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, `${where}${issue?.message ?? 'invalid value'}`);
  }
  return result.data;
}

export async function parseJsonBody<T>(c: Context, schema: ZodType<T>): Promise<T> {
  if (!/^application\/json(?:\s*;|$)/i.test(c.req.header('Content-Type') ?? '')) {
    throw new HttpError(415, 'Expected application/json.');
  }
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
  return parseWith(schema, raw);
}

// Accepts UTC or an explicit offset such as "+02:00" for query parameters.
// A timezone is required so that the server's own timezone never changes the meaning of a value.
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Validates an ISO-8601 timestamp and returns it in the canonical form stored in the database. */
export function normalizeTimestamp(value: string, field: string): string {
  if (!ISO_TIMESTAMP.test(value)) {
    throw new HttpError(400, `${field} must be an ISO-8601 timestamp with a timezone, for example 2026-12-24T10:00:00Z.`);
  }
  const time = Date.parse(value);
  if (Number.isNaN(time)) {
    throw new HttpError(400, `${field} is not a valid date.`);
  }
  return new Date(time).toISOString();
}

export function parseId(raw: string): number {
  if (!/^\d{1,9}$/.test(raw)) throw new HttpError(404, 'Not found.');
  return Number(raw);
}
