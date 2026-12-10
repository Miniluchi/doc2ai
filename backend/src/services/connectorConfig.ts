import accountService from './accountService.js';
import { decryptCredentials } from '../utils/encryption.js';
import type { SourceConfig } from '../types/domain.js';

interface SourceLike {
  platform: string;
  ownerId: string | null;
  config: string | SourceConfig;
}

/**
 * Builds the configuration a drive connector needs, credentials included.
 *
 * A Google Drive source with an owner borrows its owner's token, stored once
 * and encrypted in `accounts`: signing in again refreshes every source at once,
 * and no source keeps its own copy of the secret. Sources from before 0.2.0
 * that nobody has claimed yet still decrypt the copy they carry.
 */
export async function resolveConnectorConfig(source: SourceLike): Promise<SourceConfig> {
  const parsed: SourceConfig =
    typeof source.config === 'string' ? (JSON.parse(source.config) as SourceConfig) : source.config;

  if (source.platform === 'googledrive' && source.ownerId) {
    const credentials = await accountService.getGoogleCredentials(source.ownerId);
    return { ...parsed, credentials: { ...credentials } };
  }

  return {
    ...parsed,
    credentials: parsed.credentials
      ? (decryptCredentials(parsed.credentials as string) as Record<string, string>)
      : null,
  };
}
