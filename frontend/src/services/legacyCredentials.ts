/**
 * localStorage keys under which versions before 0.2.0 kept the Google refresh
 * token. Since 0.2.0 the token never reaches the browser; these copies are
 * deleted at start-up so an old one cannot linger in a profile.
 */
export const LEGACY_CREDENTIAL_KEYS = ['doc2ai_google_credentials', 'google_auth_data'] as const;

export function purgeLegacyCredentials(storage: Storage = window.localStorage): void {
  for (const key of LEGACY_CREDENTIAL_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Storage disabled or unavailable: nothing to purge.
    }
  }
}
