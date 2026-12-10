import { eq, isNull } from 'drizzle-orm';
import getDb from '../config/database.js';
import { accounts, sources } from '../db/schema.js';
import config from '../config/env.js';
import logger from '../config/logger.js';
import { decryptCredentials, encryptCredentials } from '../utils/encryption.js';
import type { SourceConfig } from '../types/domain.js';

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

interface StoredAccountCredentials {
  refreshToken: string;
}

/** True only for the account declared in OWNER_EMAIL. Google addresses are case-insensitive. */
export function isInstanceOwner(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase() === config.ownerEmail;
}

class AccountService {
  /**
   * Records the owner's Google refresh token after a successful sign-in.
   * Callers must have checked isInstanceOwner() first.
   */
  async upsertAccount(data: {
    email: string;
    name: string | null;
    refreshToken: string;
  }): Promise<{ id: string; email: string }> {
    const db = getDb();
    const email = data.email.trim().toLowerCase();
    const credentials = encryptCredentials({ refreshToken: data.refreshToken });

    const [account] = await db
      .insert(accounts)
      .values({ email, name: data.name, credentials })
      .onConflictDoUpdate({
        target: accounts.email,
        set: { name: data.name, credentials, updatedAt: new Date() },
      })
      .returning({ id: accounts.id, email: accounts.email });

    return account!;
  }

  /**
   * Hands the sources created before 0.2.0 (no owner) to the instance owner, and
   * drops the copy of the Google credentials each of them used to carry: from now
   * on they borrow the account's token (see resolveConnectorConfig).
   */
  async claimOrphanSources(accountId: string): Promise<number> {
    const db = getDb();
    const orphans = await db
      .select({ id: sources.id, platform: sources.platform, config: sources.config })
      .from(sources)
      .where(isNull(sources.ownerId));

    for (const orphan of orphans) {
      const parsed = JSON.parse(orphan.config) as SourceConfig;
      const cleaned = orphan.platform === 'googledrive' ? { ...parsed, credentials: null } : parsed;

      await db
        .update(sources)
        .set({ ownerId: accountId, config: JSON.stringify(cleaned) })
        .where(eq(sources.id, orphan.id));
    }

    if (orphans.length > 0) {
      logger.info({ accountId, count: orphans.length }, 'Sources from a previous version claimed');
    }
    return orphans.length;
  }

  /** Google credentials of an account: app identity from the environment, user token from the DB. */
  async getGoogleCredentials(accountId: string): Promise<GoogleCredentials> {
    const db = getDb();
    const [account] = await db
      .select({ credentials: accounts.credentials })
      .from(accounts)
      .where(eq(accounts.id, accountId))
      .limit(1);

    if (!account) {
      throw new Error('Account not found');
    }

    const { refreshToken } = decryptCredentials(account.credentials) as StoredAccountCredentials;
    return {
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      refreshToken,
    };
  }
}

const accountService = new AccountService();

export default accountService;
