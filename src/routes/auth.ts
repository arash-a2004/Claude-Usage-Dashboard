import type { Hono, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { parseJsonBody } from '../http.ts';
import { SESSION_COOKIE } from '../auth.ts';
import type { AppServices } from '../services.ts';

const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_FAILURES_PER_WINDOW = 10;

/** Slows down guessing of the dashboard password. Keyed by client address, kept in memory. */
class LoginLimiter {
  private readonly failures = new Map<string, { count: number; resetAt: number }>();

  isBlocked(key: string): boolean {
    const entry = this.failures.get(key);
    return !!entry && entry.resetAt > Date.now() && entry.count >= LOGIN_FAILURES_PER_WINDOW;
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const entry = this.failures.get(key);
    if (!entry || entry.resetAt < now) {
      this.failures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return;
    }
    entry.count += 1;
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}

function clientKey(c: Parameters<MiddlewareHandler>[0]): string {
  const address = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket
    ?.remoteAddress;
  return address ?? 'unknown';
}

function setSessionCookie(c: Parameters<MiddlewareHandler>[0], value: string, publicUrl?: string): void {
  setCookie(c, SESSION_COOKIE, value, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:' || !!publicUrl?.startsWith('https:'),
    maxAge: 12 * 60 * 60,
  });
}

export function registerAuthRoutes(app: Hono, services: AppServices): void {
  const limiter = new LoginLimiter();

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.get('/api/auth', (c) =>
    c.json({
      passwordProtected: services.sessions.required,
      loggedIn: services.sessions.isValid(getCookie(c, SESSION_COOKIE)),
    }),
  );

  app.post('/api/login', async (c) => {
    const key = clientKey(c);
    if (limiter.isBlocked(key)) return c.json({ error: 'Too many attempts. Try again in a minute.' }, 429);
    const body = await parseJsonBody(c, z.object({ password: z.string().min(1).max(1024) }));
    if (!services.sessions.checkPassword(body.password)) {
      limiter.recordFailure(key);
      return c.json({ error: 'Wrong password.' }, 401);
    }
    limiter.clear(key);
    services.sessions.prune();
    if (services.sessions.required) setSessionCookie(c, services.sessions.create(), services.publicUrl);
    return c.json({ ok: true });
  });

  app.post('/api/logout', (c) => {
    services.sessions.destroy(getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
}

/** Blocks every /api route except login and collector uploads when a password is configured. */
export function requireDashboard(sessions: AppServices['sessions']): MiddlewareHandler {
  return async (c, next) => {
    if (sessions.required && !sessions.isValid(getCookie(c, SESSION_COOKIE))) {
      return c.json({ error: 'Not signed in.' }, 401);
    }
    await next();
  };
}
