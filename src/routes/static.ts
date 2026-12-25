import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Context, Hono } from 'hono';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.cmd': 'application/octet-stream',
  '.sh': 'text/x-shellscript; charset=utf-8',
};

const fileCache = new Map<string, { mtimeMs: number; data: Uint8Array<ArrayBuffer> }>();

function sendFile(c: Context, filePath: string, extraHeaders: Record<string, string> = {}): Response | Promise<Response> {
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) return c.notFound();
    let entry = fileCache.get(filePath);
    if (!entry || entry.mtimeMs !== stats.mtimeMs) {
      entry = { mtimeMs: stats.mtimeMs, data: new Uint8Array(readFileSync(filePath)) };
      fileCache.set(filePath, entry);
    }
    return c.body(entry.data, 200, {
      'Content-Type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    });
  } catch {
    return c.notFound();
  }
}

export interface StaticOptions {
  publicDir: string;
  chartJsPath: string;
  collectorDistDir: string;
  /** File names that may be downloaded from the collector build directory. */
  downloads: string[];
}

export function registerStaticRoutes(app: Hono, options: StaticOptions): void {
  app.get('/vendor/chart.js', (c) => sendFile(c, options.chartJsPath));

  app.get('/download/:name', (c) => {
    const name = c.req.param('name');
    if (!options.downloads.includes(name)) return c.notFound();
    return sendFile(c, join(options.collectorDistDir, name), { 'Content-Disposition': `attachment; filename="${name}"` });
  });

  // Everything else is a file from public/, or falls back to the single-page app for client-side routes.
  app.get('*', (c) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return c.notFound();
    }
    const publicDir = resolve(options.publicDir);
    const target = normalize(join(publicDir, pathname));
    if (target !== publicDir && !target.startsWith(publicDir + sep)) return c.notFound();
    const isAsset = extname(pathname) !== '';
    return sendFile(c, isAsset ? target : join(publicDir, 'index.html'));
  });
}
