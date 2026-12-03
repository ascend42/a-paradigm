/**
 * Warpline is paradigm's optionalDependency (it backs the optional /api/warpline routes; tsup keeps it external).
 * An install without it (npm install --omit=optional) must answer the engine routes with a clear 503 naming what to
 * install, never a crash and never a raw module-resolution error with an absolute path; the routes that never load
 * the engine (/refs, /ledger) keep working. Proved end to end on a packed tarball installed with --omit=optional
 * (paradigm --version, paradigm serve --sections warpline); this pins the router's half.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as http from 'node:http';
import { execFileSync } from 'node:child_process';
import express from 'express';
import {
  createWarplineRouter,
  isWarplineMissing,
  WARPLINE_ERROR_DETAIL,
  WARPLINE_MISSING,
  WARPLINE_MISSING_HINT,
} from '../src/platform-server/routes/warpline.js';

const missing = (): Error =>
  Object.assign(new Error("Cannot find package '@a-company/warpline' imported from /x/node_modules/@a-company/paradigm/dist/warpline-ABC.js"), {
    code: 'ERR_MODULE_NOT_FOUND',
  });

describe('isWarplineMissing', () => {
  it('is true only for resolving @a-company/warpline itself', () => {
    expect(isWarplineMissing(missing())).toBe(true);
    expect(isWarplineMissing(Object.assign(new Error("Cannot find module '@a-company/warpline'"), { code: 'MODULE_NOT_FOUND' }))).toBe(true);
    // a dependency missing INSIDE warpline is a real failure, reported as one
    expect(isWarplineMissing(Object.assign(new Error("Cannot find package 'typescript' imported from /x/warpline/dist/a.js"), { code: 'ERR_MODULE_NOT_FOUND' }))).toBe(false);
    expect(isWarplineMissing(new Error("Cannot find package '@a-company/warpline'"))).toBe(false);
    expect(isWarplineMissing(null)).toBe(false);
  });
});

describe('/api/warpline without the optional engine installed', () => {
  let root: string;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'warpline-missing-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: root });
    const app = express();
    app.use(express.json());
    app.use('/api/warpline', createWarplineRouter(root, undefined, { loadEngine: () => Promise.reject(missing()) }));
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/warpline`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('answers every engine route 503 with what to install, never a path', async () => {
    const calls: Array<[string, RequestInit?]> = [
      ['/fabric/status'],
      ['/fabric/refs'],
      ['/fabric/shadow-tail'],
      ['/fabric/grade-report'],
      ['/fabric/knot/abc123'],
      ['/forecast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branchA: 'main', branchB: 'main' }) }],
      ['/oracle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branchA: 'main', branchB: 'main' }) }],
    ];
    for (const [p, init] of calls) {
      const res = await fetch(`${base}${p}`, init);
      const body = (await res.json()) as { error: string; detail: string };
      expect(res.status, p).toBe(503);
      expect(body, p).toEqual({ error: WARPLINE_MISSING, detail: WARPLINE_MISSING_HINT });
      expect(JSON.stringify(body)).not.toContain('node_modules');
    }
  });

  it('keeps the routes that never load the engine working', async () => {
    const refs = await fetch(`${base}/refs`);
    expect(refs.status).toBe(200);
    expect(((await refs.json()) as { head: string }).head).toBe('main');
    const ledger = await fetch(`${base}/ledger`);
    expect(ledger.status).toBe(200);
  });
});

describe('/api/warpline 500s keep the cause in the server log', () => {
  it('answers a failure inside the engine with its label and a generic detail, never the error text or a path', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'warpline-500-'));
    const inner = Object.assign(new Error("Cannot find package 'typescript' imported from /Users/someone/secret/node_modules/@a-company/warpline/dist/a.js"), { code: 'ERR_MODULE_NOT_FOUND' });
    const app = express();
    app.use(express.json());
    // a non-repo dir: /refs fails inside simple-git with the dir in its message
    app.use('/api/warpline', createWarplineRouter(root, undefined, { loadEngine: () => Promise.reject(inner) }));
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/warpline`;
      for (const [p, label] of [['/fabric/status', 'Fabric status failed'], ['/refs', 'Failed to list refs']] as const) {
        const res = await fetch(`${base}${p}`);
        const text = await res.text();
        expect(res.status, p).toBe(500);
        expect(JSON.parse(text), p).toEqual({ error: label, detail: WARPLINE_ERROR_DETAIL });
        expect(text).not.toContain('/Users/');
        expect(text).not.toContain(root);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
