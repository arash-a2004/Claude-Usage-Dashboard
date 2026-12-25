import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { DashboardSessions } from './auth.ts';
import { loadConfig, loadDotEnv } from './config.ts';
import { migrate, openDatabase } from './db.ts';
import { seedPricing } from './pricing.ts';
import { Store } from './store.ts';

function main(): void {
  loadDotEnv();
  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  migrate(db);
  const store = new Store(db);
  seedPricing(store, config.pricingSeedPath);

  const app = createApp({
    store,
    sessions: new DashboardSessions(config.dashboardPassword),
    publicDir: config.publicDir,
    publicUrl: config.publicUrl,
    collectorDistDir: config.collectorDistDir,
    chartJsPath: join(config.projectRoot, 'node_modules', 'chart.js', 'dist', 'chart.umd.js'),
    pricingSeedPath: config.pricingSeedPath,
  });

  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
    console.log(`Claude Usage Dashboard is listening on http://${config.host}:${config.port}`);
    if (!config.dashboardPassword) {
      console.log('DASHBOARD_PASSWORD is not set: anyone who can reach this address can view and administer the dashboard.');
    }
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
