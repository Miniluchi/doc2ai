import { describe, expect, it } from 'vitest';
import { LEGACY_CREDENTIAL_KEYS, purgeLegacyCredentials } from './legacyCredentials';

describe('purgeLegacyCredentials', () => {
  it('removes the refresh tokens stored by versions before 0.2.0, and nothing else', () => {
    for (const key of LEGACY_CREDENTIAL_KEYS) {
      localStorage.setItem(key, '{"refreshToken":"old"}');
    }
    localStorage.setItem('theme', 'dark');

    purgeLegacyCredentials();

    for (const key of LEGACY_CREDENTIAL_KEYS) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    expect(localStorage.getItem('theme')).toBe('dark');
  });
});
