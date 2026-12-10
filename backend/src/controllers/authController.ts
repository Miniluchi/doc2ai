import crypto from 'node:crypto';
import axios from 'axios';
import type { Request, Response } from 'express';
import config from '../config/env.js';
import logger from '../config/logger.js';
import { getAuth } from '../middleware/auth.js';
import accountService, { isInstanceOwner } from '../services/accountService.js';
import sessionService, { SESSION_TTL_MS } from '../services/sessionService.js';
import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  oauthStateCookieOptions,
  readCookie,
  sessionCookieOptions,
} from '../utils/cookies.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_IDENTITY_URL = 'https://www.googleapis.com/drive/v3/about?fields=user';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

/** Time allowed between clicking "Sign in" and coming back from Google. */
const STATE_TTL_MS = 10 * 60 * 1000;

/**
 * Reasons the frontend can explain to the user (`/?auth_error=<code>`). Only
 * these codes ever reach the URL: no token, no raw error message.
 */
export type AuthErrorCode =
  | 'access_denied'
  | 'invalid_state'
  | 'missing_code'
  | 'no_refresh_token'
  | 'identity_unavailable'
  | 'not_owner'
  | 'server_error';

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function redirectToFrontend(res: Response, error?: AuthErrorCode): void {
  const url = new URL('/', config.corsOrigin);
  if (error) url.searchParams.set('auth_error', error);
  res.redirect(url.toString());
}

class AuthController {
  /**
   * Starts the Google sign-in. The random `state` goes both into the URL sent to
   * Google and into an HttpOnly cookie: the callback accepts the answer only if
   * both match, which proves the flow was started by this browser (login CSRF).
   */
  async getGoogleAuthUrl(_req: Request, res: Response): Promise<void> {
    const state = crypto.randomBytes(32).toString('base64url');
    res.cookie(OAUTH_STATE_COOKIE, state, oauthStateCookieOptions(STATE_TTL_MS));

    const params = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: config.google.redirectUri,
      response_type: 'code',
      // Least privilege: Doc2AI only lists, downloads and exports Drive files.
      scope: GOOGLE_DRIVE_SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    res.json({ success: true, data: { authUrl: `${GOOGLE_AUTH_URL}?${params.toString()}` } });
  }

  /**
   * Google redirects here after consent. The Google tokens never leave the
   * backend: the browser only receives an opaque session cookie.
   */
  async googleCallback(req: Request, res: Response): Promise<void> {
    const { code, error, state } = req.query as Record<string, string | undefined>;
    const expectedState = readCookie(req, OAUTH_STATE_COOKIE);
    // Single use, whatever happens next.
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/auth' });

    if (error) {
      logger.warn({ error }, 'Google sign-in cancelled or refused');
      redirectToFrontend(res, 'access_denied');
      return;
    }

    if (!state || !expectedState || !sameValue(state, expectedState)) {
      logger.warn({ ip: req.ip }, 'OAuth callback refused: state missing or mismatched');
      redirectToFrontend(res, 'invalid_state');
      return;
    }

    if (!code) {
      redirectToFrontend(res, 'missing_code');
      return;
    }

    try {
      const tokenResponse = await axios.post<{ access_token: string; refresh_token?: string }>(
        GOOGLE_TOKEN_URL,
        {
          client_id: config.google.clientId,
          client_secret: config.google.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: config.google.redirectUri,
        },
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );

      const { access_token: accessToken, refresh_token: refreshToken } = tokenResponse.data;
      if (!refreshToken) {
        redirectToFrontend(res, 'no_refresh_token');
        return;
      }

      let email: string | undefined;
      let name: string | null = null;
      try {
        const identity = await axios.get<{
          user?: { emailAddress?: string; displayName?: string };
        }>(GOOGLE_IDENTITY_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
        email = identity.data.user?.emailAddress;
        name = identity.data.user?.displayName ?? null;
      } catch (identityError) {
        logger.warn({ err: identityError }, 'Could not read the Google account identity');
      }

      // No identity, no session: an unknown account cannot be checked against OWNER_EMAIL.
      if (!email) {
        redirectToFrontend(res, 'identity_unavailable');
        return;
      }

      if (!isInstanceOwner(email)) {
        logger.warn({ email }, 'Sign-in refused: account is not the owner of this instance');
        redirectToFrontend(res, 'not_owner');
        return;
      }

      const account = await accountService.upsertAccount({ email, name, refreshToken });
      await accountService.claimOrphanSources(account.id);

      const session = await sessionService.createSession(account.id);
      res.cookie(SESSION_COOKIE, session.token, sessionCookieOptions(SESSION_TTL_MS));

      logger.info({ email: account.email }, 'Owner signed in');
      redirectToFrontend(res);
    } catch (callbackError) {
      logger.error({ err: callbackError }, 'Google OAuth callback failed');
      redirectToFrontend(res, 'server_error');
    }
  }

  /** Who is signed in — lets the frontend decide between the login screen and the dashboard. */
  async getSession(req: Request, res: Response): Promise<void> {
    const auth = getAuth(req);
    res.json({ success: true, data: { email: auth.email, name: auth.name } });
  }

  /** Revokes the session server-side, then clears the cookie. */
  async logout(req: Request, res: Response): Promise<void> {
    try {
      const token = readCookie(req, SESSION_COOKIE);
      if (token) {
        await sessionService.revokeSession(token);
      }

      const { maxAge: _maxAge, ...cookieOptions } = sessionCookieOptions(0);
      res.clearCookie(SESSION_COOKIE, cookieOptions);
      res.json({ success: true, message: 'Signed out' });
    } catch (error) {
      logger.error({ err: error }, 'Logout failed');
      res.status(500).json({ success: false, message: 'Logout failed' });
    }
  }
}

export default AuthController;
