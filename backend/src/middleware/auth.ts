import type { NextFunction, Request, Response } from 'express';
import config from '../config/env.js';
import logger from '../config/logger.js';
import sessionService from '../services/sessionService.js';
import { readCookie, SESSION_COOKIE } from '../utils/cookies.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function resolveSession(req: Request): Promise<boolean> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return false;

  const session = await sessionService.findValidSession(token);
  if (!session) return false;

  req.auth = { accountId: session.accountId, email: session.email, name: session.name };
  return true;
}

/**
 * Deny by default: mounted in front of every private route, it lets a request
 * through only with a valid, unexpired session cookie. Every refusal is logged,
 * so that repeated attempts show up in the backend logs.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (await resolveSession(req)) {
      next();
      return;
    }
  } catch (error) {
    logger.error({ err: error }, 'Session lookup failed');
  }

  logger.warn(
    { method: req.method, path: req.originalUrl, ip: req.ip },
    'Access denied: no valid session',
  );
  res.status(401).json({
    success: false,
    code: 'UNAUTHENTICATED',
    message: 'Authentication required',
  });
}

/**
 * For the few public routes whose answer is richer for the owner (the deep
 * health check): attaches the session when there is one, never refuses.
 */
export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await resolveSession(req);
  } catch (error) {
    logger.error({ err: error }, 'Session lookup failed');
  }
  next();
}

/**
 * CSRF guard for state-changing requests. SameSite=Strict already keeps the
 * session cookie away from other sites, but not from other ports of the same
 * host: a page served on http://localhost:8080 is "same-site" with the app.
 * Browsers always send `Origin` on cross-origin POST/PUT/DELETE, so any value
 * other than the frontend's own origin is refused. Requests without `Origin`
 * (curl, server-to-server) are not browser-driven and still need a session.
 */
export function verifyOrigin(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin === undefined || origin === config.corsOrigin) {
    next();
    return;
  }

  logger.warn(
    { method: req.method, path: req.originalUrl, origin, ip: req.ip },
    'Request refused: foreign origin',
  );
  res.status(403).json({ success: false, code: 'FORBIDDEN_ORIGIN', message: 'Origin not allowed' });
}

/** The authenticated account of a request that went through requireAuth. */
export function getAuth(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) {
    throw new Error('getAuth() called on a route that is not behind requireAuth');
  }
  return req.auth;
}
