import { beforeAll, describe, expect, it } from 'bun:test';
import type { NextFunction, Request, Response } from 'express';
import { optionalAuth, requireAuth, verifyOrigin } from './auth.js';
import { insertAccount, sessionCookieFor, useTestDatabase } from '../test/testDb.js';

interface FakeResponse {
  statusCode: number | null;
  body: unknown;
}

function makeReq(headers: Record<string, string> = {}, method = 'GET'): Request {
  return { headers, method, originalUrl: '/api/sources', ip: '127.0.0.1' } as unknown as Request;
}

function makeRes(): Response & FakeResponse {
  const res = {
    statusCode: null as number | null,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res as unknown as Response & FakeResponse;
}

function makeNext(): NextFunction & { called: boolean } {
  const next = (() => {
    next.called = true;
  }) as NextFunction & { called: boolean };
  next.called = false;
  return next;
}

let ownerCookie: string;
let ownerId: string;

beforeAll(async () => {
  await useTestDatabase();
  ({ id: ownerId } = await insertAccount('owner@example.com'));
  ownerCookie = await sessionCookieFor(ownerId);
});

describe('requireAuth', () => {
  it('refuses a request without a session cookie', async () => {
    const res = makeRes();
    const next = makeNext();
    await requireAuth(makeReq(), res, next);

    expect(next.called).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('refuses a forged session token', async () => {
    const res = makeRes();
    const next = makeNext();
    await requireAuth(makeReq({ cookie: 'doc2ai_session=forged' }), res, next);

    expect(next.called).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('ignores the former Authorization: Bearer scheme', async () => {
    const res = makeRes();
    const next = makeNext();
    await requireAuth(makeReq({ authorization: 'Bearer anything' }), res, next);

    expect(next.called).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('lets a valid session through and exposes the account', async () => {
    const req = makeReq({ cookie: ownerCookie });
    const next = makeNext();
    await requireAuth(req, makeRes(), next);

    expect(next.called).toBe(true);
    expect(req.auth).toEqual({
      accountId: ownerId,
      email: 'owner@example.com',
      name: 'owner@example.com',
    });
  });
});

describe('optionalAuth', () => {
  it('never refuses, and attaches the account only with a valid session', async () => {
    const anonymous = makeReq();
    const anonymousNext = makeNext();
    await optionalAuth(anonymous, makeRes(), anonymousNext);
    expect(anonymousNext.called).toBe(true);
    expect(anonymous.auth).toBeUndefined();

    const owner = makeReq({ cookie: ownerCookie });
    await optionalAuth(owner, makeRes(), makeNext());
    expect(owner.auth?.accountId).toBe(ownerId);
  });
});

describe('verifyOrigin', () => {
  it('lets read-only methods through whatever their origin', () => {
    const next = makeNext();
    verifyOrigin(makeReq({ origin: 'http://evil.test' }, 'GET'), makeRes(), next);
    expect(next.called).toBe(true);
  });

  it('refuses a state-changing request from another origin — even another port of localhost', () => {
    for (const origin of ['http://evil.test', 'http://localhost:8080']) {
      const res = makeRes();
      const next = makeNext();
      verifyOrigin(makeReq({ origin }, 'DELETE'), res, next);

      expect(next.called).toBe(false);
      expect(res.statusCode).toBe(403);
    }
  });

  it('accepts the frontend origin, and requests sent without Origin', () => {
    const sameOrigin = makeNext();
    verifyOrigin(makeReq({ origin: 'http://localhost:5173' }, 'POST'), makeRes(), sameOrigin);
    expect(sameOrigin.called).toBe(true);

    const noOrigin = makeNext();
    verifyOrigin(makeReq({}, 'POST'), makeRes(), noOrigin);
    expect(noOrigin.called).toBe(true);
  });
});
