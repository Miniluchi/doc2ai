/**
 * Access-control contract of the whole API, run against the production HTTP
 * stack (configureApp) and a real database:
 *
 * 1. Every route answers 401 without a session, except the four listed in
 *    PUBLIC_ROUTES. Routes are discovered from the router itself, so a route
 *    added later without protection makes this test fail.
 * 2. With a session, a source of another account behaves as if it did not exist.
 * 3. State-changing requests from a foreign origin are refused even with a session.
 */
import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import express from 'express';
import type { Router } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import getDb from '../config/database.js';
import { sources } from '../db/schema.js';
import {
  insertAccount,
  insertJob,
  insertSource,
  sessionCookieFor,
  useTestDatabase,
} from '../test/testDb.js';

// The monitoring engine and the Redis queue start background work on import;
// they are irrelevant to access control and replaced by inert stubs.
const monitoringStub = {
  isRunning: true,
  getStatus: mock(async () => ({
    isRunning: true,
    activeMonitors: 0,
    totalActiveSources: 0,
    lastSync: null,
    exportDestinations: ['private/destination'],
    recentLogs: [],
  })),
  getLogs: mock(async () => []),
  start: mock(async () => undefined),
  stop: mock(async () => undefined),
  syncSource: mock(async () => undefined),
  startSourceMonitoring: mock(async () => undefined),
  stopSourceMonitoring: mock(async () => undefined),
};

const healthStub = {
  runHealthProbes: mock(async () => ({
    status: 'ok',
    probes: [{ name: 'export-path', status: 'ok', message: 'ok', observed: '/app/exports' }],
  })),
};

interface RouteEntry {
  method: string;
  path: string;
}

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  name: string;
  regexp: RegExp;
  handle: Router & { stack?: Layer[] };
}

/** Express 4 compiles `router.use('/sources', r)` into /^\/sources\/?(?=\/|$)/i. */
function mountPath(layer: Layer): string {
  const match = /^\^\\\/(.*?)\\\/\?\(\?=\\\/\|\$\)$/.exec(layer.regexp.source);
  if (!match) {
    throw new Error(`Unsupported mount pattern: ${layer.regexp.source}`);
  }
  return `/${match[1]!.replace(/\\\//g, '/')}`;
}

function listRoutes(stack: Layer[], prefix = ''): RouteEntry[] {
  const routes: RouteEntry[] = [];
  for (const layer of stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        routes.push({ method: method.toUpperCase(), path: `${prefix}${layer.route.path}` });
      }
    } else if (layer.name === 'router' && layer.handle.stack) {
      routes.push(...listRoutes(layer.handle.stack, `${prefix}${mountPath(layer)}`));
    }
  }
  return routes;
}

let server: Server;
let baseUrl: string;
let allRoutes: RouteEntry[];
let publicRoutes: readonly string[];
let ownerCookie: string;
let ownSourceId: string;
let otherSourceId: string;
let otherJobId: string;
const originals: Record<string, unknown> = {};

beforeAll(async () => {
  await useTestDatabase();

  originals['monitoring'] = await import('../services/monitoringService.js');
  originals['queue'] = await import('../services/queueService.js');
  originals['health'] = await import('../services/healthService.js');
  mock.module('../services/monitoringService.js', () => ({ default: monitoringStub }));
  mock.module('../services/queueService.js', () => ({ default: {} }));
  mock.module('../services/healthService.js', () => healthStub);

  const { configureApp } = await import('../app.js');
  const routesModule = await import('./index.js');
  allRoutes = listRoutes((routesModule.default as unknown as { stack: Layer[] }).stack);
  publicRoutes = routesModule.PUBLIC_ROUTES;

  server = configureApp(express()).listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const owner = await insertAccount('owner@example.com');
  const other = await insertAccount('someone-else@example.com');
  ownerCookie = await sessionCookieFor(owner.id);

  ({ id: ownSourceId } = await insertSource(owner.id, 'Mine'));
  ({ id: otherSourceId } = await insertSource(other.id, 'Not mine'));
  await insertJob(ownSourceId, 'mine.docx');
  ({ id: otherJobId } = await insertJob(otherSourceId, 'not-mine.docx'));
});

afterAll(() => {
  server.close();
  mock.module('../services/monitoringService.js', () => originals['monitoring']);
  mock.module('../services/queueService.js', () => originals['queue']);
  mock.module('../services/healthService.js', () => originals['health']);
});

function call(
  method: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${baseUrl}/api${path}`, { method, headers, redirect: 'manual' });
}

describe('deny by default', () => {
  it('discovers the routes from the router (sanity check)', () => {
    expect(allRoutes.length).toBeGreaterThan(25);
    expect(allRoutes).toContainEqual({ method: 'DELETE', path: '/sources/:id' });
  });

  it('every PUBLIC_ROUTES entry is a real route (no stale exemption)', () => {
    const declared = allRoutes.map((route) => `${route.method} ${route.path}`);
    for (const entry of publicRoutes) {
      expect(declared).toContain(entry);
    }
  });

  it('every other route answers 401 without a session', async () => {
    const unprotected: string[] = [];

    for (const route of allRoutes) {
      const key = `${route.method} ${route.path}`;
      if (publicRoutes.includes(key)) continue;

      const response = await call(route.method, route.path.replace(/:\w+/g, 'some-id'));
      if (response.status !== 401) {
        unprotected.push(`${key} → ${response.status}`);
      }
    }

    expect(unprotected).toEqual([]);
  });

  it('an unknown API path also answers 401: nothing is enumerable without a session', async () => {
    expect((await call('GET', '/does-not-exist')).status).toBe(401);
  });

  it('the endpoints removed in 0.2.0 are gone', async () => {
    const declared = allRoutes.map((route) => `${route.method} ${route.path}`);
    expect(declared).not.toContain('POST /conversions');
    expect(declared).not.toContain('POST /sources/test-credentials');
  });
});

describe('public routes reveal nothing sensitive', () => {
  it('the deep health check gives the verdict only, without a session', async () => {
    const response = await call('GET', '/monitoring/health');
    const body = (await response.json()) as { data: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(body.data['status']).toBe('ok');
    expect(body.data['probes']).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('/app/exports');
  });

  it('...and the probe details to the signed-in owner', async () => {
    const response = await call('GET', '/monitoring/health', { cookie: ownerCookie });
    const body = (await response.json()) as { data: Record<string, unknown> };

    expect(body.data['probes']).toBeDefined();
  });
});

describe('record ownership', () => {
  it('lists only the sources of the signed-in account', async () => {
    const response = await call('GET', '/sources', { cookie: ownerCookie });
    const body = (await response.json()) as { data: Array<{ id: string }> };

    expect(body.data.map((source) => source.id)).toEqual([ownSourceId]);
  });

  it("answers 404 for another account's source, on every operation", async () => {
    const attempts: Array<[string, string]> = [
      ['GET', `/sources/${otherSourceId}`],
      ['PUT', `/sources/${otherSourceId}`],
      ['DELETE', `/sources/${otherSourceId}`],
      ['POST', `/sources/${otherSourceId}/sync`],
      ['POST', `/sources/${otherSourceId}/test`],
      ['POST', `/monitoring/sync/${otherSourceId}`],
      ['GET', `/monitoring/sources/${otherSourceId}/logs`],
      ['GET', `/conversions/${otherJobId}`],
    ];

    for (const [method, path] of attempts) {
      const response = await call(method, path, { cookie: ownerCookie });
      expect(`${method} ${path} → ${response.status}`).toBe(`${method} ${path} → 404`);
    }

    // The delete attempt above did not delete anything.
    const stillThere = await getDb().select().from(sources).where(eq(sources.id, otherSourceId));
    expect(stillThere).toHaveLength(1);
  });

  it("does not list another account's conversion jobs", async () => {
    const response = await call('GET', '/conversions', { cookie: ownerCookie });
    const body = (await response.json()) as { data: Array<{ fileName: string }> };

    expect(body.data.map((job) => job.fileName)).toEqual(['mine.docx']);
  });

  it('never sends credentials back, even encrypted', async () => {
    const response = await call('GET', `/sources/${ownSourceId}`, { cookie: ownerCookie });
    const body = (await response.json()) as { data: { config: { credentials: unknown } } };

    expect(body.data.config.credentials).toBeNull();
  });
});

describe('CSRF', () => {
  it('refuses a state-changing request from another origin, even with a valid session', async () => {
    const response = await call('DELETE', `/sources/${ownSourceId}`, {
      cookie: ownerCookie,
      origin: 'http://localhost:8080',
    });

    expect(response.status).toBe(403);
    const stillThere = await getDb().select().from(sources).where(eq(sources.id, ownSourceId));
    expect(stillThere).toHaveLength(1);
  });
});
