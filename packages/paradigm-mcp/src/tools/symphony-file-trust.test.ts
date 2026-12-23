/**
 * ^file-trust (packages/paradigm/src/commands/symphony/.purpose): a file
 * request for a path on the hard-deny list is refused before any request
 * record exists; an ordinary path becomes a pending request for the owner's
 * human to rule on.
 *
 * Through the symphony tool handler, with the default trust config. HOME is the
 * suite's sandbox (vitest.setup.ts), so the score folder is a temp one.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleSymphonyTool } from './symphony.js';
import { listFileRequests } from '../utils/symphony-loader.js';

let root: string;
const ctx = () => ({ rootDir: root }) as never;
const request = async (filePath: string) =>
  JSON.parse((await handleSymphonyTool('paradigm_symphony_request_file', { filePath, from: 'peer-agent', reason: 'needed for the review' }, ctx())).text) as Record<string, unknown>;

beforeAll(() => {
  // Never the real home: the score folder is resolved from HOME when the loader is imported.
  expect(os.homedir()).not.toBe(process.env.PARADIGM_TEST_REAL_HOME);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-file-trust-'));
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('^file-trust on paradigm_symphony request_file', () => {
  // @covers ^file-trust:refused
  // @covers #SymphonyEventBridge:entry behind mcp:paradigm_symphony#request_file
  it.each(['.env', '.env.production', 'deploy/server.key', 'certs/site.pem', 'config/credentials.json'])('refuses %s: on the hard-deny list, and no request is recorded', async (filePath) => {
    const before = listFileRequests().length;
    const res = await request(filePath);
    expect(String(res.error)).toContain('hard-deny');
    expect(res.requestId).toBeUndefined();
    expect(listFileRequests().length).toBe(before);
  });

  // @covers ^file-trust:allowed
  it('lets an ordinary source path through as a pending request', async () => {
    const before = listFileRequests('pending').length;
    const res = await request('src/orders/allocation.ts');
    expect(res.error).toBeUndefined();
    expect(res.status).toBe('pending');
    const pending = listFileRequests('pending');
    expect(pending.length).toBe(before + 1);
    expect(pending.some((r) => r.request.requestId === res.requestId && r.request.filePath === 'src/orders/allocation.ts')).toBe(true);
  });
});
