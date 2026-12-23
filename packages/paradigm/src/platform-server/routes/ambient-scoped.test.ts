/**
 * The platform ambient routes after 9.0: nominations and debates are removed.
 * The two nomination routes answer without touching the old files.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import express from 'express';
import type { Server } from 'http';

import { createAmbientRouter } from './ambient.js';
import type { PlatformWsContext } from '../ws/index.js';
import { appendLearningRows, pathFor, readLearningRows } from '../../../../paradigm-mcp/src/utils/learning-stores.js';

let root: string;
let server: Server;
let base: string;
const broadcasts: Array<Record<string, unknown>> = [];

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ambient-scoped-'));
  const ws = { broadcast: (m: Record<string, unknown>) => broadcasts.push(m) } as unknown as PlatformWsContext;
  const app = express();
  app.use(express.json());
  app.use('/ambient', createAmbientRouter(root, ws));
  server = await new Promise<Server>(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ambient`;
});

afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  fs.rmSync(root, { recursive: true, force: true });
});

// Checks GET /api/ambient/nominations, POST /api/ambient/nominations/:id/engage (9.0: nominations are removed)
// @keeps an existing nominations file is left in place: neither route reads it or writes it
describe('ambient routes: nominations are removed in 9.0', () => {
  const seed = (): { repoFile: string; userFile: string; before: string[] } => {
    const repoFile = path.join(root, '.paradigm', 'events', 'nominations.jsonl');
    fs.mkdirSync(path.dirname(repoFile), { recursive: true });
    fs.writeFileSync(repoFile, JSON.stringify({ id: 'r1', agent: 'kit', urgency: 'high' }) + '\n', 'utf8');
    appendLearningRows('nominations', root, [{ id: 'u1', agent: 'kit', urgency: 'low' }]);
    const userFile = pathFor('nominations', 'user', root);
    return { repoFile, userFile, before: [fs.readFileSync(repoFile, 'utf8'), fs.readFileSync(userFile, 'utf8')] };
  };

  it('GET /nominations answers an empty list and says the data is not available in 9', async () => {
    const { repoFile, userFile, before } = seed();
    const res = await fetch(`${base}/nominations?pending_only=false&include_debates=true`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-paradigm-not-available-in-9')).toBe('nominations');
    expect(await res.json()).toEqual([]);
    expect([fs.readFileSync(repoFile, 'utf8'), fs.readFileSync(userFile, 'utf8')]).toEqual(before);
  });

  it('POST /nominations/:id/engage answers 410 and changes no row', async () => {
    const { repoFile, userFile, before } = seed();
    const res = await fetch(`${base}/nominations/u1/engage`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ response: 'accepted' }),
    });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ not_available_in_9: true });
    expect([fs.readFileSync(repoFile, 'utf8'), fs.readFileSync(userFile, 'utf8')]).toEqual(before);
    expect(readLearningRows<{ id: string; engaged?: boolean }>('nominations', root).some(n => n.engaged)).toBe(false);
    expect(broadcasts.filter(b => b.type === 'ambient:nomination')).toEqual([]);
  });
});
