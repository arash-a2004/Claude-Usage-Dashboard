import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { HttpError } from './http.ts';
import type { AppServices } from './services.ts';
import { registerAuthRoutes, requireDashboard } from './routes/auth.ts';
import { MAX_BODY_BYTES, registerIngestRoutes } from './routes/ingest.ts';
import { registerMemberRoutes } from './routes/members.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerStatsRoutes } from './routes/stats.ts';
import { registerStaticRoutes } from './routes/static.ts';

export const DOWNLOADABLE_FILES = ['install.cmd', 'install.sh'];

export function createApp(services: AppServices): Hono {
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
  });

  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ error: error.message }, error.status as ContentfulStatusCode);
    console.error(error);
    return c.json({ error: 'Internal server error.' }, 500);
  });

  app.use('/api/*', bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: 'Payload exceeds 2 MB.' }, 413),
  }));
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (c.req.method !== 'GET' && c.req.header('Sec-Fetch-Site') === 'cross-site') {
      return c.json({ error: 'Cross-site request denied.' }, 403);
    }
    await next();
  });

  // Public: health, login state and collector uploads (authenticated by install token).
  registerAuthRoutes(app, services);
  registerIngestRoutes(app, services);

  // Everything else under /api needs a dashboard session when a password is configured.
  app.use('/api/*', requireDashboard(services.sessions));
  registerMemberRoutes(app, services);
  registerSettingsRoutes(app, services);
  registerStatsRoutes(app, services);

  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));
  registerStaticRoutes(app, {
    publicDir: services.publicDir,
    chartJsPath: services.chartJsPath,
    collectorDistDir: services.collectorDistDir,
    downloads: DOWNLOADABLE_FILES,
  });

  return app;
}
