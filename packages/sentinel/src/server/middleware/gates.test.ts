/**
 * ^api-authenticated and ^rate-limited (packages/sentinel/portal.yaml), each
 * with its allowed and its refused case, over real HTTP.
 *
 * The two middlewares are mounted on a small express app in the order
 * createApp mounts them on the observability routes (rate limiter, then
 * auth('write')), and requests go through a listening server. The routers
 * behind them are not under test here.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAuthMiddleware } from './auth.js';
import { createRateLimiter } from './rate-limit.js';
import type { AuthConfig, RateLimitConfig } from '../../types.js';

const now = Date.now();
const authConfig: AuthConfig = {
  enabled: true,
  tokens: [
    { id: 't-write', name: 'writer', token: 'write-token', permissions: ['write'], createdAt: new Date(now).toISOString() },
    { id: 't-read', name: 'reader', token: 'read-token', permissions: ['read'], createdAt: new Date(now).toISOString() },
    { id: 't-old', name: 'expired', token: 'old-token', permissions: ['admin'], createdAt: new Date(now - 2e9).toISOString(), expiresAt: new Date(now - 1e9).toISOString() },
  ],
};
const LIMIT = 3;
const rule = { maxRequestsPerMinute: LIMIT, maxEntriesPerBatch: 100, samplingRate: 1 };
const rateConfig = { enabled: true, global: { ...rule, maxRequestsPerMinute: 1000 }, perService: { metered: rule } } as unknown as RateLimitConfig;

let server: Server;
let base: string;
let handled = 0;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  const auth = createAuthMiddleware(authConfig);
  const ok = (_req: express.Request, res: express.Response) => { handled++; res.json({ ok: true }); };
  app.post('/guarded', auth('write'), ok);
  app.post('/metered', createRateLimiter(rateConfig), ok);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const post = (route: string, headers: Record<string, string> = {}, body: unknown = {}) =>
  fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('^api-authenticated', () => {
  // @covers ^api-authenticated:refused
  it('refuses a request with no token, a malformed header, an unknown token and an expired one: 401, and the route never runs', async () => {
    const before = handled;
    for (const headers of [{}, { authorization: 'write-token' }, { authorization: 'Bearer nope' }, { authorization: 'Bearer old-token' }]) {
      const res = await post('/guarded', headers as Record<string, string>);
      expect(res.status, JSON.stringify(headers)).toBe(401);
      expect(typeof ((await res.json()) as { error: string }).error).toBe('string');
    }
    expect(handled).toBe(before);
  });

  // @covers ^api-authenticated:refused
  it('refuses a read-only token on a write route: 403', async () => {
    const before = handled;
    const res = await post('/guarded', { authorization: 'Bearer read-token' });
    expect(res.status).toBe(403);
    expect(handled).toBe(before);
  });

  // @covers ^api-authenticated:allowed
  it('lets a write token through to the route', async () => {
    const before = handled;
    const res = await post('/guarded', { authorization: 'Bearer write-token' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(handled).toBe(before + 1);
  });
});

describe('^rate-limited', () => {
  // @covers ^rate-limited:allowed
  // @covers ^rate-limited:refused
  it(`lets ${LIMIT} requests a minute through for one service, then answers 429 with a wait, and the route does not run`, async () => {
    const before = handled;
    for (let i = 0; i < LIMIT; i++) {
      expect((await post('/metered', {}, { service: 'metered' })).status, `request ${i + 1}`).toBe(200);
    }
    expect(handled).toBe(before + LIMIT);
    const over = await post('/metered', {}, { service: 'metered' });
    expect(over.status).toBe(429);
    const body = (await over.json()) as { error: string; retryAfterMs: number };
    expect(body.retryAfterMs).toBeGreaterThan(0);
    expect(body.retryAfterMs).toBeLessThanOrEqual(60_000);
    expect(handled).toBe(before + LIMIT);
  });
});
