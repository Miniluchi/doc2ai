import type { CookieOptions, Request } from 'express';
import config from '../config/env.js';

/** Session cookie: holds the opaque session token, never readable by scripts. */
export const SESSION_COOKIE = 'doc2ai_session';

/** Short-lived cookie binding an OAuth `state` value to the browser that started the flow. */
export const OAUTH_STATE_COOKIE = 'doc2ai_oauth_state';

/**
 * Reads one cookie from the raw `Cookie` header.
 *
 * Kept in-house rather than pulling `cookie-parser`: the need is a single lookup,
 * and every dependency added to the request path is one more to audit.
 */
export function readCookie(req: Pick<Request, 'headers'>, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;

    if (part.slice(0, separator).trim() !== name) continue;

    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Attributes of the session cookie.
 *
 * - `httpOnly`: invisible to JavaScript, so an XSS cannot read the session.
 * - `sameSite: 'strict'`: never attached to a request initiated by another site.
 * - `secure`: only when the frontend is served over HTTPS — on the default
 *   http://localhost setup a Secure cookie would not be sent back by every browser.
 */
export function sessionCookieOptions(maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.secureCookies,
    path: '/',
    maxAge: maxAgeMs,
  };
}

/**
 * Attributes of the OAuth state cookie. It must survive the top-level redirect
 * coming back from accounts.google.com, which is a cross-site navigation: that
 * rules out `strict`, and `lax` is the strictest value that still works.
 */
export function oauthStateCookieOptions(maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/api/auth',
    maxAge: maxAgeMs,
  };
}
