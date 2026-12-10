import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import getDb from '../config/database.js';
import { accounts } from '../db/schema.js';
import { useTestDatabase } from '../test/testDb.js';

let identityEmail: string | undefined = 'owner@example.com';

const axiosStub = {
  post: mock(async () => ({
    data: { access_token: 'google-access', refresh_token: 'google-refresh' },
  })),
  get: mock(async () => ({
    data: { user: identityEmail ? { emailAddress: identityEmail, displayName: 'Owner' } : {} },
  })),
};

let server: Server;
let baseUrl: string;
let originalAxios: unknown;

beforeAll(async () => {
  await useTestDatabase();

  originalAxios = await import('axios');
  mock.module('axios', () => ({ default: axiosStub }));

  const { default: authRouter } = await import('../routes/auth.js');
  const app = express();
  app.use('/api/auth', authRouter);
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  mock.module('axios', () => originalAxios);
});

beforeEach(() => {
  identityEmail = 'owner@example.com';
  axiosStub.post.mockClear();
  axiosStub.get.mockClear();
});

async function startSignIn(): Promise<{ state: string; stateCookie: string; setCookie: string }> {
  const response = await fetch(`${baseUrl}/api/auth/google`);
  const body = (await response.json()) as { data: { authUrl: string } };
  const state = new URL(body.data.authUrl).searchParams.get('state')!;
  const setCookie = response.headers.getSetCookie().join('\n');
  return { state, stateCookie: `doc2ai_oauth_state=${state}`, setCookie };
}

function callback(query: string, cookie?: string): Promise<Response> {
  return fetch(`${baseUrl}/api/auth/google/callback?${query}`, {
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
  });
}

function sessionCookieOf(response: Response): string | undefined {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith('doc2ai_session='));
}

describe('GET /api/auth/google', () => {
  it('binds a random state to the browser with an HttpOnly cookie', async () => {
    const first = await startSignIn();
    const second = await startSignIn();

    expect(first.state).toHaveLength(43); // 32 random bytes, base64url
    expect(first.state).not.toBe(second.state);
    expect(first.setCookie).toContain(`doc2ai_oauth_state=${first.state}`);
    expect(first.setCookie).toContain('HttpOnly');
    expect(first.setCookie).toContain('SameSite=Lax');
  });

  it('asks Google for read-only access to the Drive (least privilege)', async () => {
    const response = await fetch(`${baseUrl}/api/auth/google`);
    const body = (await response.json()) as { data: { authUrl: string } };

    expect(new URL(body.data.authUrl).searchParams.get('scope')).toBe(
      'https://www.googleapis.com/auth/drive.readonly',
    );
  });
});

describe('GET /api/auth/google/callback', () => {
  it('refuses a callback whose state was not issued to this browser (login CSRF)', async () => {
    const { state } = await startSignIn();

    const withoutCookie = await callback(`code=c&state=${state}`);
    const mismatched = await callback(`code=c&state=${state}`, 'doc2ai_oauth_state=other');

    for (const response of [withoutCookie, mismatched]) {
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(
        'http://localhost:5173/?auth_error=invalid_state',
      );
      expect(sessionCookieOf(response)).toBeUndefined();
    }
    // The authorization code was never even exchanged.
    expect(axiosStub.post).not.toHaveBeenCalled();
  });

  it('refuses any Google account other than OWNER_EMAIL', async () => {
    identityEmail = 'colleague@example.com';
    const { state, stateCookie } = await startSignIn();

    const response = await callback(`code=c&state=${state}`, stateCookie);

    expect(response.headers.get('location')).toBe('http://localhost:5173/?auth_error=not_owner');
    expect(sessionCookieOf(response)).toBeUndefined();
    const stored = await getDb()
      .select()
      .from(accounts)
      .where(eq(accounts.email, 'colleague@example.com'));
    expect(stored).toHaveLength(0);
  });

  it('refuses to open a session when the Google identity cannot be read', async () => {
    identityEmail = undefined;
    const { state, stateCookie } = await startSignIn();

    const response = await callback(`code=c&state=${state}`, stateCookie);

    expect(response.headers.get('location')).toBe(
      'http://localhost:5173/?auth_error=identity_unavailable',
    );
    expect(sessionCookieOf(response)).toBeUndefined();
  });

  it('signs the owner in with an HttpOnly, SameSite=Strict session cookie — and no token in the URL', async () => {
    const { state, stateCookie } = await startSignIn();

    const response = await callback(`code=c&state=${state}`, stateCookie);
    const sessionCookie = sessionCookieOf(response);

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('http://localhost:5173/');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Strict');
    expect(sessionCookie).not.toContain('google-refresh');

    const session = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { cookie: sessionCookie!.split(';')[0]! },
    });
    expect(session.status).toBe(200);
    expect(((await session.json()) as { data: { email: string } }).data.email).toBe(
      'owner@example.com',
    );
  });

  it('logout revokes the session server-side', async () => {
    const { state, stateCookie } = await startSignIn();
    const cookie = sessionCookieOf(await callback(`code=c&state=${state}`, stateCookie))!.split(
      ';',
    )[0]!;

    const logout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { cookie },
    });
    const after = await fetch(`${baseUrl}/api/auth/session`, { headers: { cookie } });

    expect(logout.status).toBe(200);
    expect(after.status).toBe(401);
  });
});
