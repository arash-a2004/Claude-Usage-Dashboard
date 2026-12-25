import { existsSync } from 'node:fs';
import path from 'node:path';
import { installationOrigin } from './install.ts';

export interface Config {
  host: string;
  port: number;
  databasePath: string;
  /** Null leaves the dashboard open to anyone who can reach the server. */
  dashboardPassword: string | null;
  projectRoot: string;
  publicDir: string;
  collectorDistDir: string;
  pricingSeedPath: string;
  /** Address teammates use to reach the server; used only to build install commands. */
  publicUrl: string;
}

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

/** Loads KEY=VALUE lines from a .env file in the working directory, if one exists. */
export function loadDotEnv(file = '.env'): void {
  if (existsSync(file)) process.loadEnvFile(file);
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value === '') return 8086;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${value}".`);
  }
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = parsePort(env.PORT);
  const publicUrl = installationOrigin(env.PUBLIC_URL || `http://localhost:${port}`);
  return {
    host: env.HOST ?? '127.0.0.1',
    port,
    databasePath: path.resolve(env.DATABASE_PATH ?? path.join(PROJECT_ROOT, 'data', 'dashboard.sqlite')),
    dashboardPassword: env.DASHBOARD_PASSWORD ? env.DASHBOARD_PASSWORD : null,
    projectRoot: PROJECT_ROOT,
    publicDir: env.PUBLIC_DIR ?? path.join(PROJECT_ROOT, 'public'),
    collectorDistDir: env.COLLECTOR_DIST_DIR ?? path.join(PROJECT_ROOT, 'collector-dist'),
    pricingSeedPath: env.PRICING_SEED_PATH ?? path.join(PROJECT_ROOT, 'pricing', 'pricing.json'),
    publicUrl,
  };
}
