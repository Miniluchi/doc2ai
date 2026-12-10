import { beforeAll, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import getDb from '../config/database.js';
import { accounts, sources } from '../db/schema.js';
import accountService, { isInstanceOwner } from './accountService.js';
import { resolveConnectorConfig } from './connectorConfig.js';
import { encryptCredentials } from '../utils/encryption.js';
import { insertSource, useTestDatabase } from '../test/testDb.js';

beforeAll(async () => {
  await useTestDatabase();
});

describe('isInstanceOwner', () => {
  it('accepts the OWNER_EMAIL account, whatever the case', () => {
    expect(isInstanceOwner('owner@example.com')).toBe(true);
    expect(isInstanceOwner('  Owner@Example.COM ')).toBe(true);
  });

  it('refuses any other account, and a missing identity', () => {
    expect(isInstanceOwner('colleague@example.com')).toBe(false);
    expect(isInstanceOwner('owner@example.com.evil.test')).toBe(false);
    expect(isInstanceOwner(undefined)).toBe(false);
    expect(isInstanceOwner('')).toBe(false);
  });
});

describe('accountService', () => {
  it('stores the refresh token encrypted, and replaces it on the next sign-in', async () => {
    const first = await accountService.upsertAccount({
      email: 'Owner@Example.com',
      name: 'Owner',
      refreshToken: 'first-token',
    });
    const second = await accountService.upsertAccount({
      email: 'owner@example.com',
      name: 'Owner',
      refreshToken: 'second-token',
    });

    expect(second.id).toBe(first.id);

    const [row] = await getDb().select().from(accounts).where(eq(accounts.id, first.id));
    expect(row?.credentials).not.toContain('second-token');

    const credentials = await accountService.getGoogleCredentials(first.id);
    expect(credentials.refreshToken).toBe('second-token');
    expect(credentials.clientSecret).toBe('test-client-secret');
  });

  it('claims pre-0.2.0 sources and drops the credential copy they carried', async () => {
    const owner = await accountService.upsertAccount({
      email: 'owner@example.com',
      name: 'Owner',
      refreshToken: 'owner-token',
    });
    const legacy = await insertSource(null, 'Legacy', {
      sourcePath: 'root',
      destination: 'docs',
      credentials: encryptCredentials({ refreshToken: 'old-copy' }),
    });

    const claimed = await accountService.claimOrphanSources(owner.id);

    const [row] = await getDb().select().from(sources).where(eq(sources.id, legacy.id));
    expect(claimed).toBeGreaterThanOrEqual(1);
    expect(row?.ownerId).toBe(owner.id);
    expect(JSON.parse(row!.config).credentials).toBeNull();
  });

  it("an owned source borrows its owner's current token", async () => {
    const owner = await accountService.upsertAccount({
      email: 'owner@example.com',
      name: 'Owner',
      refreshToken: 'current-token',
    });

    const connectorConfig = await resolveConnectorConfig({
      platform: 'googledrive',
      ownerId: owner.id,
      config: JSON.stringify({ sourcePath: 'root', destination: 'docs', credentials: null }),
    });

    expect(connectorConfig.credentials).toEqual({
      clientId: 'test-client-id.apps.googleusercontent.com',
      clientSecret: 'test-client-secret',
      refreshToken: 'current-token',
    });
  });
});
