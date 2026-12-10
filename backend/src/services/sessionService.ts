import crypto from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import getDb from '../config/database.js';
import { accounts, sessions } from '../db/schema.js';
import logger from '../config/logger.js';

/** Absolute session lifetime: the owner signs in with Google again after this. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface SessionAccount {
  accountId: string;
  email: string;
  name: string | null;
  expiresAt: Date;
}

/**
 * The browser holds the token, the database holds its SHA-256. A stolen copy of
 * the database therefore cannot be replayed as a session cookie.
 */
export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

class SessionService {
  /** Opens a session and returns the token to put in the cookie — shown once, never stored. */
  async createSession(accountId: string): Promise<{ token: string; expiresAt: Date }> {
    const db = getDb();
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.purgeExpired();
    await db.insert(sessions).values({ id: hashSessionToken(token), accountId, expiresAt });

    logger.info({ accountId, expiresAt }, 'Session opened');
    return { token, expiresAt };
  }

  /** Resolves a cookie token to its account, or null when unknown or expired. */
  async findValidSession(token: string): Promise<SessionAccount | null> {
    if (!token) return null;

    const db = getDb();
    const [row] = await db
      .select({
        accountId: accounts.id,
        email: accounts.email,
        name: accounts.name,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(accounts, eq(sessions.accountId, accounts.id))
      .where(and(eq(sessions.id, hashSessionToken(token)), gt(sessions.expiresAt, new Date())))
      .limit(1);

    return row ?? null;
  }

  /** Logout: the token stops working immediately, whatever the cookie's own expiry says. */
  async revokeSession(token: string): Promise<void> {
    const db = getDb();
    await db.delete(sessions).where(eq(sessions.id, hashSessionToken(token)));
  }

  async purgeExpired(): Promise<void> {
    const db = getDb();
    await db.delete(sessions).where(lte(sessions.expiresAt, new Date()));
  }
}

const sessionService = new SessionService();

export default sessionService;
