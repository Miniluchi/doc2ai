import { describe, expect, it } from 'bun:test';
import type { Request } from 'express';
import { readCookie, sessionCookieOptions, oauthStateCookieOptions } from './cookies.js';

function req(cookie?: string): Pick<Request, 'headers'> {
  return { headers: cookie === undefined ? {} : { cookie } } as Pick<Request, 'headers'>;
}

describe('readCookie', () => {
  it('returns null without a Cookie header', () => {
    expect(readCookie(req(), 'doc2ai_session')).toBeNull();
  });

  it('finds the cookie among others', () => {
    expect(readCookie(req('theme=dark; doc2ai_session=abc123; lang=fr'), 'doc2ai_session')).toBe(
      'abc123',
    );
  });

  it('does not match on a name prefix', () => {
    expect(readCookie(req('doc2ai_session_old=zzz'), 'doc2ai_session')).toBeNull();
  });

  it('keeps "=" characters inside the value', () => {
    expect(readCookie(req('t=a=b=='), 't')).toBe('a=b==');
  });

  it('returns null on a malformed encoding instead of throwing', () => {
    expect(readCookie(req('t=%E0%A4%A'), 't')).toBeNull();
  });
});

describe('cookie attributes', () => {
  it('session cookie is HttpOnly and SameSite=Strict', () => {
    const options = sessionCookieOptions(1000);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('strict');
    expect(options.path).toBe('/');
  });

  it('OAuth state cookie is HttpOnly, Lax (survives the Google redirect) and scoped to /api/auth', () => {
    const options = oauthStateCookieOptions(1000);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/api/auth');
  });

  it('is not Secure on the default http://localhost setup', () => {
    expect(sessionCookieOptions(1000).secure).toBe(false);
  });
});
