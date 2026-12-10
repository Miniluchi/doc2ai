import type { Request, Response, NextFunction } from 'express';

// Keys that would reach Object.prototype through a plain-object assignment.
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Trims strings and strips angle brackets from every string of the request body and
 * query, at any depth. Arrays stay arrays: they used to be rebuilt as objects
 * ({"0": ".docx"}), which corrupted every list a client sent.
 */
export function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.trim().replace(/[<>]/g, '');
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (typeof value === 'object' && value !== null) {
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(key)) {
        sanitized[key] = sanitizeValue(entry);
      }
    }
    return sanitized;
  }
  return value;
}

export function sanitizeInput(req: Request, _res: Response, next: NextFunction): void {
  if (req.body) {
    req.body = sanitizeValue(req.body);
  }

  if (req.query) {
    req.query = sanitizeValue(req.query) as typeof req.query;
  }

  next();
}
