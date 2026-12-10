import { beforeAll, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import getDb from '../config/database.js';
import { sessions } from '../db/schema.js';
import sessionService, { hashSessionToken, SESSION_TTL_MS } from './sessionService.js';
import { insertAccount, useTestDatabase } from '../test/testDb.js';

let accountId: string;

beforeAll(async () => {
  await useTestDatabase();
  ({ id: accountId } = await insertAccount('owner@example.com'));
});

describe('sessionService', () => {
  it('resolves a fresh session to its account', async () => {
    const { token, expiresAt } = await sessionService.createSession(accountId);
    const session = await sessionService.findValidSession(token);

    expect(session?.accountId).toBe(accountId);
    expect(session?.email).toBe('owner@example.com');
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + SESSION_TTL_MS - 5000);
  });

  it('stores only the SHA-256 of the token, never the token itself', async () => {
    const { token } = await sessionService.createSession(accountId);
    const rows = await getDb().select().from(sessions);

    expect(rows.some((row) => row.id === token)).toBe(false);
    expect(rows.some((row) => row.id === hashSessionToken(token))).toBe(true);
  });

  it('generates unpredictable tokens (256 bits, never reused)', async () => {
    const a = await sessionService.createSession(accountId);
    const b = await sessionService.createSession(accountId);

    expect(a.token).not.toBe(b.token);
    expect(Buffer.from(a.token, 'base64url').length).toBe(32);
  });

  it('rejects an unknown token', async () => {
    expect(await sessionService.findValidSession('forged-token')).toBeNull();
    expect(await sessionService.findValidSession('')).toBeNull();
  });

  it('rejects an expired session', async () => {
    const { token } = await sessionService.createSession(accountId);
    await getDb()
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, hashSessionToken(token)));

    expect(await sessionService.findValidSession(token)).toBeNull();
  });

  it('a revoked session stops working immediately', async () => {
    const { token } = await sessionService.createSession(accountId);
    await sessionService.revokeSession(token);

    expect(await sessionService.findValidSession(token)).toBeNull();
  });
});
