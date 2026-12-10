import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import express from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { loggerOptions } from './logger.js';

const lines: string[] = [];
const testLogger = pino(
  { ...loggerOptions, level: 'info' },
  { write: (line: string) => lines.push(line) },
);

function logged(): string {
  return lines.join('\n');
}

let server: Server;
let baseUrl: string;

beforeAll(() => {
  const app = express();
  app.use(pinoHttp({ logger: testLogger }));
  app.get('/api/sources', (_req, res) => {
    res.cookie('doc2ai_session', 'NEW-SESSION-TOKEN', { httpOnly: true });
    res.json({ ok: true });
  });
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe('logger', () => {
  it('never writes the session cookie of a request, nor the one set in a response', async () => {
    lines.length = 0;
    await fetch(`${baseUrl}/api/sources`, {
      headers: { cookie: 'doc2ai_session=SESSION-TOKEN-IN-REQUEST' },
    });

    expect(logged()).toContain('/api/sources');
    expect(logged()).not.toContain('SESSION-TOKEN-IN-REQUEST');
    expect(logged()).not.toContain('NEW-SESSION-TOKEN');
  });

  it('reduces an axios error to its diagnosis: no client secret, no refresh token', () => {
    lines.length = 0;
    const googleError = Object.assign(new Error('Request failed with status code 401'), {
      isAxiosError: true,
      code: 'ERR_BAD_REQUEST',
      config: {
        method: 'post',
        url: 'https://oauth2.googleapis.com/token',
        data: 'client_id=x&client_secret=THE-CLIENT-SECRET&refresh_token=THE-REFRESH-TOKEN',
      },
      request: { _header: 'POST /token ... refresh_token=THE-REFRESH-TOKEN' },
      response: { status: 401, data: { error: 'invalid_grant' } },
    });

    testLogger.error({ err: googleError }, 'authenticate failed');

    expect(logged()).toContain('invalid_grant');
    expect(logged()).toContain('oauth2.googleapis.com/token');
    expect(logged()).not.toContain('THE-CLIENT-SECRET');
    expect(logged()).not.toContain('THE-REFRESH-TOKEN');
  });

  it('masks credential fields logged by mistake', () => {
    lines.length = 0;
    testLogger.info({ source: { refreshToken: 'LEAKED', credentials: { a: 'LEAKED-TOO' } } }, 'x');

    expect(logged()).not.toContain('LEAKED');
  });
});
