export interface Member {
  id: number;
  name: string;
  createdAt: string;
  revokedAt: string | null;
  lastSyncAt: string | null;
}

/** One API request as recorded by a collector. Never contains conversation content. */
export interface SampleInput {
  /** SHA-256 hex of the Claude message id. Idempotency key per member. */
  sampleKey: string;
  /** ISO-8601 UTC, millisecond precision, e.g. 2026-12-24T10:00:00.000Z */
  occurredAt: string;
  /** Model name exactly as written in the transcript. */
  model: string;
  /** SHA-256 hex of the Claude Code session id. */
  sessionKey: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface UsageTotals extends TokenCounts {
  requests: number;
  totalTokens: number;
  /** Estimated at list prices, for the priced requests only; see unpricedRequests for coverage. */
  costUsd: number | null;
  unpricedRequests: number;
}

export interface PriceRow {
  /** Model name as it appears in transcripts, e.g. claude-sonnet-4-5. */
  model: string;
  /** USD per million tokens. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
