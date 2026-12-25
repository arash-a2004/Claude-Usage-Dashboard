import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { normalizeTimestamp, parseWith } from '../http.ts';
import type { AppServices } from '../services.ts';
import type { Bucket, DateRange } from '../store.ts';

const querySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  tz: z.coerce.number().int().min(-14 * 60).max(14 * 60).optional(),
  bucket: z.enum(['day', 'hour']).optional(),
  memberId: z.coerce.number().int().positive().optional(),
});

interface StatsQuery {
  range: DateRange;
  /** Offset from UTC in minutes, used only for bucket labels. */
  tz: number;
  bucket: Bucket;
  byModel: boolean;
  memberId?: number;
}

function parseStatsQuery(c: Context): StatsQuery {
  const url = new URL(c.req.url);
  const query = parseWith(querySchema, Object.fromEntries(url.searchParams));
  const byModel = url.searchParams.get('byModel');
  return {
    range: {
      from: query.from !== undefined ? normalizeTimestamp(query.from, 'from') : null,
      to: query.to !== undefined ? normalizeTimestamp(query.to, 'to') : null,
    },
    tz: query.tz ?? 0,
    bucket: query.bucket ?? 'day',
    byModel: byModel === '1' || byModel === 'true',
    memberId: query.memberId,
  };
}

export function registerStatsRoutes(app: Hono, services: AppServices): void {
  const { store } = services;

  app.get('/api/stats/summary', (c) => {
    const { range } = parseStatsQuery(c);
    return c.json({ range, ...store.summary(range) });
  });

  app.get('/api/stats/series', (c) => {
    const query = parseStatsQuery(c);
    return c.json({ range: query.range, bucket: query.bucket, points: store.series(query.range, query.bucket, query.tz, query) });
  });

  app.get('/api/stats/members', (c) => {
    const { range } = parseStatsQuery(c);
    return c.json({ range, members: store.memberStats(range) });
  });

  app.get('/api/stats/models', (c) => {
    const { range, memberId } = parseStatsQuery(c);
    return c.json({ range, models: store.modelStats(range, memberId) });
  });

  app.get('/api/stats/activity', (c) => {
    const { range, tz, memberId } = parseStatsQuery(c);
    return c.json({ range, cells: store.activity(range, tz, memberId) });
  });
}
