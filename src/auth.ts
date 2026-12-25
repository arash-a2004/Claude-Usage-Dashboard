import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_COOKIE = 'cud_session';

export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Install tokens are only ever stored as a SHA-256 digest. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function parseBearer(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

/**
 * Dashboard sessions live in memory: restarting the server signs everyone out,
 * which is acceptable for a password that a manager can always re-enter.
 */
export class DashboardSessions {
  private readonly password: string | null;
  private readonly ttlMs: number;
  private readonly sessions = new Map<string, number>();

  constructor(password: string | null, ttlMs = SESSION_TTL_MS) {
    this.password = password;
    this.ttlMs = ttlMs;
  }

  get required(): boolean {
    return this.password !== null;
  }

  checkPassword(password: string): boolean {
    if (this.password === null) return true;
    const given = createHash('sha256').update(password).digest();
    const expected = createHash('sha256').update(this.password).digest();
    return timingSafeEqual(given, expected);
  }

  create(): string {
    const id = randomBytes(32).toString('base64url');
    this.sessions.set(id, Date.now() + this.ttlMs);
    return id;
  }

  isValid(id: string | undefined): boolean {
    if (this.password === null) return true;
    if (!id) return false;
    const expiresAt = this.sessions.get(id);
    if (expiresAt === undefined) return false;
    if (expiresAt < Date.now()) {
      this.sessions.delete(id);
      return false;
    }
    return true;
  }

  destroy(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }

  prune(): void {
    const now = Date.now();
    for (const [id, expiresAt] of this.sessions) {
      if (expiresAt < now) this.sessions.delete(id);
    }
  }
}

export { SESSION_COOKIE };
