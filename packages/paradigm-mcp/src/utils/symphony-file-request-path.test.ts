/**
 * approveFileRequest must never deliver a file outside the project (8.3.0 coverage pass):
 * a plain string-prefix check let a sibling folder through (/tmp/proj-evil starts with /tmp/proj),
 * and a symlink inside the project could point anywhere.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let base: string;
let proj: string;
let loader: typeof import('./symphony-loader.js');
const prevHome = process.env.HOME;
const who = { id: 'agent-1', name: 'tester', type: 'agent' } as never;

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-freq-')));
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  fs.mkdirSync(path.join(base, 'proj-evil'));
  fs.mkdirSync(path.join(base, 'home'));
  fs.writeFileSync(path.join(proj, 'ok.txt'), 'inside\n');
  fs.writeFileSync(path.join(base, 'proj-evil', 'secret.txt'), 'outside\n');
  fs.writeFileSync(path.join(base, 'outside.txt'), 'outside\n');
  fs.symlinkSync(path.join(base, 'outside.txt'), path.join(proj, 'link.txt'));
  process.env.HOME = path.join(base, 'home'); // SCORE_DIR is computed at import
  vi.resetModules();
  loader = await import('./symphony-loader.js');
});

afterAll(() => {
  process.env.HOME = prevHome;
  fs.rmSync(base, { recursive: true, force: true });
});

const approve = (filePath: string) => {
  const rec = loader.createFileRequest({ filePath, requester: who, reason: 'test' });
  return loader.approveFileRequest(rec.request.requestId, proj);
};

describe('approveFileRequest path containment', () => {
  it('isInsideDir compares by path relation, not string prefix', () => {
    expect(loader.isInsideDir('/tmp/proj/a.txt', '/tmp/proj')).toBe(true);
    expect(loader.isInsideDir('/tmp/proj', '/tmp/proj')).toBe(true);
    expect(loader.isInsideDir('/tmp/proj-evil/a.txt', '/tmp/proj')).toBe(false);
    expect(loader.isInsideDir('/tmp/a.txt', '/tmp/proj')).toBe(false);
  });

  it('refuses a sibling folder whose name starts with the project name', () => {
    expect(approve('../proj-evil/secret.txt')).toMatchObject({ success: false, error: 'File path escapes project directory' });
  });

  it('refuses a symlink inside the project that points outside it', () => {
    expect(approve('link.txt')).toMatchObject({ success: false, error: 'File path escapes project directory' });
  });

  it('still delivers a normal file inside the project', () => {
    expect(approve('ok.txt').success).toBe(true);
  });
});
