import type { Store } from './store.ts';
import type { DashboardSessions } from './auth.ts';

/** Everything the routes need, so that tests can build an app around an in-memory database. */
export interface AppServices {
  store: Store;
  sessions: DashboardSessions;
  publicUrl?: string;
  publicDir: string;
  collectorDistDir: string;
  chartJsPath: string;
  pricingSeedPath: string;
}
