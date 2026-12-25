import type { Hono } from 'hono';
import { z } from 'zod';
import { parseBearer } from '../auth.ts';
import { normalizeTimestamp, parseJsonBody } from '../http.ts';
import type { AppServices } from '../services.ts';
import type { SampleInput } from '../types.ts';

export const MAX_SAMPLES_PER_REQUEST = 500;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

const HEX_64 = /^[0-9a-f]{64}$/;
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;
const TOKEN_COUNT = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const sampleSchema = z.strictObject({
  sampleKey: z.string().regex(HEX_64, 'must be 64 lowercase hex characters'),
  occurredAt: z.iso.datetime().max(40),
  model: z
    .string()
    .regex(PRINTABLE_ASCII, 'must be printable ASCII')
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(100)),
  sessionKey: z.string().regex(HEX_64, 'must be 64 lowercase hex characters'),
  inputTokens: TOKEN_COUNT,
  outputTokens: TOKEN_COUNT,
  cacheReadTokens: TOKEN_COUNT,
  cacheWriteTokens: TOKEN_COUNT,
});

const ingestSchema = z.strictObject({
  samples: z.array(sampleSchema).min(1).max(MAX_SAMPLES_PER_REQUEST),
});

export function registerIngestRoutes(app: Hono, services: AppServices): void {
  app.post(
    '/api/ingest/samples',
    async (c) => {
      const token = parseBearer(c.req.header('Authorization'));
      const member = token ? services.store.findMemberByToken(token) : null;
      if (!member) return c.json({ error: 'Unknown or revoked install token.' }, 401);

      const body = await parseJsonBody(c, ingestSchema);
      const samples: SampleInput[] = body.samples.map((sample) => ({
        ...sample,
        occurredAt: normalizeTimestamp(sample.occurredAt, 'samples.occurredAt'),
      }));
      const accepted = services.store.ingestSamples(member.id, samples);
      return c.json({ accepted });
    },
  );
}
