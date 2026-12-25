import * as sqlite from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export type SqliteValue = string | number | null;

export interface Statement {
  run(...params: SqliteValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: SqliteValue[]): unknown;
  all(...params: SqliteValue[]): unknown[];
}

export interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

interface DatabaseOptions {
  timeout?: number;
  enableForeignKeyConstraints?: boolean;
}

type DatabaseConstructor = new (filePath: string, options?: DatabaseOptions) => Database;

// Node 26 renamed DatabaseSync to Database and kept the old name as a deprecated alias;
// Node 22 and 24 only know DatabaseSync.
const nodeSqlite = sqlite as unknown as { Database?: DatabaseConstructor; DatabaseSync: DatabaseConstructor };
const SqliteDatabase = nodeSqlite.Database ?? nodeSqlite.DatabaseSync;

export function openDatabase(filePath: string): Database {
  if (filePath !== ':memory:') mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new SqliteDatabase(filePath, { timeout: 5000, enableForeignKeyConstraints: true });
  db.exec('PRAGMA busy_timeout = 5000');
  if (filePath !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  return db;
}

export function inTransaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Each entry runs once, in order, inside its own transaction. Append new entries; never edit shipped ones.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE members (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    revoked_at TEXT,
    last_sync_at TEXT
  );

  CREATE TABLE samples (
    member_id INTEGER NOT NULL REFERENCES members(id),
    sample_key TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    model TEXT NOT NULL,
    session_key TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    PRIMARY KEY (member_id, sample_key)
  );
  CREATE INDEX samples_occurred_at ON samples(occurred_at);
  CREATE INDEX samples_member_occurred_at ON samples(member_id, occurred_at);

  CREATE TABLE pricing (
    model TEXT PRIMARY KEY,
    input REAL NOT NULL,
    output REAL NOT NULL,
    cache_read REAL NOT NULL,
    cache_write REAL NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
];

export function migrate(db: Database): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((row) => row.version),
  );
  MIGRATIONS.forEach((sql, index) => {
    const version = index + 1;
    if (applied.has(version)) return;
    inTransaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
    });
  });
}
