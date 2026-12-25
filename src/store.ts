import { hashToken } from './auth.ts';
import { inTransaction } from './db.ts';
import type { Database, SqliteValue } from './db.ts';
import type { Member, PriceRow, SampleInput, UsageTotals } from './types.ts';

export interface DateRange {
  /** ISO-8601 UTC, inclusive, or null for no lower bound. */
  from: string | null;
  /** ISO-8601 UTC, exclusive, or null for no upper bound. */
  to: string | null;
}

export type Bucket = 'day' | 'hour';

export interface SeriesPoint extends UsageTotals {
  bucket: string;
  model: string | null;
}

export interface MemberStats extends Member, UsageTotals {
  sessions: number;
  lastSeenAt: string | null;
}

export interface ModelStats extends UsageTotals {
  model: string;
}

export interface ActivityCell {
  /** 0 = Sunday … 6 = Saturday, in the viewer's timezone. */
  weekday: number;
  hour: number;
  requests: number;
}

export interface Summary extends UsageTotals {
  activeMembers: number;
  sessions: number;
}

interface TotalsRow {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number | null;
  unpriced_requests: number;
}

interface MemberRow extends TotalsRow {
  id: number;
  name: string;
  created_at: string;
  revoked_at: string | null;
  last_sync_at: string | null;
  sessions: number;
  last_seen_at: string | null;
}

interface ModelRow extends TotalsRow {
  model: string;
}

interface SeriesRow extends TotalsRow {
  bucket: string;
  model: string | null;
}

// Queries alias the samples table as "s" and join pricing as "p".
const COST_USD =
  'CASE WHEN p.model IS NULL THEN NULL ELSE (s.input_tokens * p.input + s.output_tokens * p.output + ' +
  's.cache_read_tokens * p.cache_read + s.cache_write_tokens * p.cache_write) / 1000000.0 END';
const TOTALS = `COUNT(s.sample_key) AS requests,
  COALESCE(SUM(s.input_tokens), 0) AS input_tokens,
  COALESCE(SUM(s.output_tokens), 0) AS output_tokens,
  COALESCE(SUM(s.cache_read_tokens), 0) AS cache_read_tokens,
  COALESCE(SUM(s.cache_write_tokens), 0) AS cache_write_tokens,
  SUM(${COST_USD}) AS cost_usd,
  COALESCE(SUM(CASE WHEN s.sample_key IS NOT NULL AND p.model IS NULL THEN 1 ELSE 0 END), 0) AS unpriced_requests`;

function toTotals(row: TotalsRow): UsageTotals {
  const inputTokens = Number(row.input_tokens);
  const outputTokens = Number(row.output_tokens);
  const cacheReadTokens = Number(row.cache_read_tokens);
  const cacheWriteTokens = Number(row.cache_write_tokens);
  return {
    requests: Number(row.requests),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    costUsd: row.requests === 0 ? 0 : row.cost_usd,
    unpricedRequests: Number(row.unpriced_requests),
  };
}

function rangeClause(range: DateRange): { sql: string; params: SqliteValue[] } {
  const clauses: string[] = [];
  const params: SqliteValue[] = [];
  if (range.from !== null) {
    clauses.push(' AND s.occurred_at >= ?');
    params.push(range.from);
  }
  if (range.to !== null) {
    clauses.push(' AND s.occurred_at < ?');
    params.push(range.to);
  }
  return { sql: clauses.join(''), params };
}

/** SQLite date modifier that shifts UTC timestamps to the viewer's wall clock. */
function tzModifier(tzOffsetMinutes: number): string {
  return `${tzOffsetMinutes < 0 ? '-' : '+'}${Math.abs(tzOffsetMinutes)} minutes`;
}

function toMember(row: MemberRow): Member {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    lastSyncAt: row.last_sync_at,
  };
}

export class Store {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  private all<T>(sql: string, params: SqliteValue[] = []): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  private get<T>(sql: string, params: SqliteValue[] = []): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  // ---- members -----------------------------------------------------------------------

  listMembers(): Member[] {
    return this.all<MemberRow>('SELECT * FROM members ORDER BY name COLLATE NOCASE, id').map(toMember);
  }

  getMember(id: number): Member | null {
    const row = this.get<MemberRow>('SELECT * FROM members WHERE id = ?', [id]);
    return row ? toMember(row) : null;
  }

  findMemberByName(name: string): Member | null {
    const row = this.get<MemberRow>('SELECT * FROM members WHERE name = ? COLLATE NOCASE ORDER BY id LIMIT 1', [name]);
    return row ? toMember(row) : null;
  }

  /** Only members with a valid, non-revoked token can upload. */
  findMemberByToken(token: string): Member | null {
    const row = this.get<MemberRow>('SELECT * FROM members WHERE token_hash = ? AND revoked_at IS NULL', [hashToken(token)]);
    return row ? toMember(row) : null;
  }

  createMember(name: string, token: string): Member {
    const result = this.db
      .prepare('INSERT INTO members (name, token_hash, created_at) VALUES (?, ?, ?)')
      .run(name, hashToken(token), new Date().toISOString());
    return this.getMember(Number(result.lastInsertRowid)) as Member;
  }

  renameMember(id: number, name: string): Member | null {
    this.db.prepare('UPDATE members SET name = ? WHERE id = ?').run(name, id);
    return this.getMember(id);
  }

  /** Issues a new token and re-enables the member if they had been revoked. */
  rotateMemberToken(id: number, token: string): Member | null {
    this.db
      .prepare('UPDATE members SET token_hash = ?, revoked_at = NULL WHERE id = ?')
      .run(hashToken(token), id);
    return this.getMember(id);
  }

  revokeMember(id: number): Member | null {
    this.db.prepare('UPDATE members SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), id);
    return this.getMember(id);
  }

  touchMemberSync(id: number): void {
    this.db.prepare('UPDATE members SET last_sync_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  // ---- samples -----------------------------------------------------------------------

  /**
   * Inserts samples, or merges them with existing rows for the same member and key:
   * counts keep the larger value and the timestamp the earlier one. Re-sending a
   * batch is therefore a no-op. Returns the number of rows received.
   */
  ingestSamples(memberId: number, samples: SampleInput[]): number {
    const statement = this.db.prepare(`
      INSERT INTO samples
        (member_id, sample_key, occurred_at, model, session_key, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(member_id, sample_key) DO UPDATE SET
        occurred_at = MIN(samples.occurred_at, excluded.occurred_at),
        model = excluded.model,
        session_key = excluded.session_key,
        input_tokens = MAX(samples.input_tokens, excluded.input_tokens),
        output_tokens = MAX(samples.output_tokens, excluded.output_tokens),
        cache_read_tokens = MAX(samples.cache_read_tokens, excluded.cache_read_tokens),
        cache_write_tokens = MAX(samples.cache_write_tokens, excluded.cache_write_tokens)`);
    inTransaction(this.db, () => {
      this.touchMemberSync(memberId);
      for (const sample of samples) {
        statement.run(
          memberId,
          sample.sampleKey,
          sample.occurredAt,
          sample.model,
          sample.sessionKey,
          sample.inputTokens,
          sample.outputTokens,
          sample.cacheReadTokens,
          sample.cacheWriteTokens,
        );
      }
    });
    return samples.length;
  }

  // ---- statistics --------------------------------------------------------------------

  summary(range: DateRange): Summary {
    const { sql, params } = rangeClause(range);
    const row = this.get<TotalsRow & { active_members: number; sessions: number }>(
      `SELECT ${TOTALS},
        COUNT(DISTINCT s.member_id) AS active_members,
        COUNT(DISTINCT s.member_id || ':' || s.session_key) AS sessions
      FROM samples s LEFT JOIN pricing p ON p.model = s.model WHERE 1 = 1${sql}`,
      params,
    ) as TotalsRow & { active_members: number; sessions: number };
    return {
      ...toTotals(row),
      activeMembers: Number(row.active_members),
      sessions: Number(row.sessions),
    };
  }

  /** Usage per time bucket, optionally split by model. Bucket labels are wall-clock strings in the given timezone. */
  series(
    range: DateRange,
    bucket: Bucket,
    tzOffsetMinutes: number,
    options: { byModel?: boolean; memberId?: number } = {},
  ): SeriesPoint[] {
    const { sql, params } = rangeClause(range);
    const memberIdClause = options.memberId !== undefined ? ' AND s.member_id = ?' : '';
    const modelColumn = options.byModel ? 's.model' : 'NULL';
    const modelGroup = options.byModel ? ', s.model' : '';
    const rows = this.all<SeriesRow>(
      `SELECT strftime(?, s.occurred_at, ?) AS bucket, ${modelColumn} AS model, ${TOTALS}
      FROM samples s LEFT JOIN pricing p ON p.model = s.model WHERE 1 = 1${sql}${memberIdClause}
      GROUP BY bucket${modelGroup} ORDER BY bucket${modelGroup}`,
      [bucket === 'hour' ? '%Y-%m-%dT%H:00' : '%Y-%m-%d', tzModifier(tzOffsetMinutes), ...params, ...(options.memberId !== undefined ? [options.memberId] : [])],
    );
    return rows.map((row) => ({ bucket: row.bucket, model: row.model, ...toTotals(row) }));
  }

  /** Every member, including those with no usage in the range. */
  memberStats(range: DateRange): MemberStats[] {
    const { sql, params } = rangeClause(range);
    const rows = this.all<MemberRow>(
      `SELECT m.id, m.name, m.created_at, m.revoked_at, m.last_sync_at, MAX(s.occurred_at) AS last_seen_at,
        COUNT(DISTINCT s.session_key) AS sessions, ${TOTALS}
      FROM members m
      LEFT JOIN samples s ON s.member_id = m.id${sql}
      LEFT JOIN pricing p ON p.model = s.model
      GROUP BY m.id ORDER BY m.name COLLATE NOCASE, m.id`,
      params,
    );
    return rows.map((row) => ({ ...toMember(row), ...toTotals(row), sessions: row.sessions, lastSeenAt: row.last_seen_at }));
  }

  modelStats(range: DateRange, memberId?: number): ModelStats[] {
    const { sql, params } = rangeClause(range);
    const memberFilter = memberId === undefined ? '' : ' AND s.member_id = ?';
    if (memberId !== undefined) params.push(memberId);
    const rows = this.all<ModelRow>(
      `SELECT s.model, ${TOTALS}
      FROM samples s LEFT JOIN pricing p ON p.model = s.model WHERE 1 = 1${sql}${memberFilter}
      GROUP BY s.model
      ORDER BY SUM(s.input_tokens + s.output_tokens + s.cache_read_tokens + s.cache_write_tokens) DESC, s.model`,
      params,
    );
    return rows.map((row) => ({ model: row.model, ...toTotals(row) }));
  }

  /** Request counts per weekday and hour of day in the given timezone. Empty cells are omitted. */
  activity(range: DateRange, tzOffsetMinutes: number, memberId?: number): ActivityCell[] {
    const { sql, params } = rangeClause(range);
    const modifier = tzModifier(tzOffsetMinutes);
    const memberIdClause = memberId !== undefined ? ' AND s.member_id = ?' : '';
    return this.all<ActivityCell & Record<string, number>>(
      `SELECT CAST(strftime('%w', s.occurred_at, ?) AS INTEGER) AS weekday,
        CAST(strftime('%H', s.occurred_at, ?) AS INTEGER) AS hour,
        COUNT(*) AS requests
      FROM samples s WHERE 1 = 1${sql}${memberIdClause}
      GROUP BY weekday, hour`,
      [modifier, modifier, ...params, ...(memberId !== undefined ? [memberId] : [])],
    ).map((row) => ({ weekday: Number(row.weekday), hour: Number(row.hour), requests: Number(row.requests) }));
  }

  // ---- pricing and settings ----------------------------------------------------------

  getPricing(): PriceRow[] {
    return this.all<PriceRow>('SELECT model, input, output, cache_read AS cacheRead, cache_write AS cacheWrite FROM pricing ORDER BY model');
  }

  /** "seed" adds models that are missing and keeps edited prices; "replace" overwrites the whole table. */
  setPricing(rows: PriceRow[], mode: 'seed' | 'replace'): void {
    inTransaction(this.db, () => {
      if (mode === 'replace') this.db.exec('DELETE FROM pricing');
      const statement = this.db.prepare(
        'INSERT INTO pricing (model, input, output, cache_read, cache_write) VALUES (?, ?, ?, ?, ?) ' +
          (mode === 'seed' ? 'ON CONFLICT(model) DO NOTHING' : 'ON CONFLICT(model) DO UPDATE SET input = excluded.input, output = excluded.output, cache_read = excluded.cache_read, cache_write = excluded.cache_write'),
      );
      for (const row of rows) {
        statement.run(row.model, row.input, row.output, row.cacheRead, row.cacheWrite);
      }
    });
  }

  getSetting(key: string): string | null {
    const row = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : null;
  }

  setSetting(key: string, value: string | null): void {
    if (value === null) {
      this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    } else {
      this.db
        .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, value);
    }
  }
}
