// @keeps one validator decides whether an id may become a path segment, and a protocol id that is a path reads no file and writes none
/**
 * Fifth security check, F: the shared id test (#safe-id) and its use for
 * protocol ids. The project is a temp folder made here.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SAFE_ID, UnsafeIdError, isSafeId, isSafeIdPath, safeId, safeIdPath } from './safe-id.js';
import { loadProtocol, updateProtocol } from './protocol-loader.js';

describe('#safe-id', () => {
  it('is ^[A-Za-z0-9_-]{1,80}$', () => {
    expect(SAFE_ID.source).toBe('^[A-Za-z0-9_-]{1,80}$');
    for (const ok of ['thr-0a1b2c3d', 'freq-00ff', 'A_b-9', 'x'.repeat(80)]) expect(isSafeId(ok), ok).toBe(true);
    for (const bad of ['', '.', '..', '../peers', 'a/b', 'a\\b', 'a.b', 'a b', 'a\0b', 'C:', 'x'.repeat(81), 'é', undefined, null, 7]) expect(isSafeId(bad), String(bad)).toBe(false);
  });

  it('safeId throws a plain error that does not echo the id', () => {
    expect(() => safeId('../../repo-ids', 'thread')).toThrow(UnsafeIdError);
    expect(() => safeId('../../repo-ids', 'thread')).toThrow('not a valid thread id (letters, digits, _ and -, at most 80): nothing was read or written');
    expect(safeId('thr-1', 'thread')).toBe('thr-1');
  });

  it('an id of several names is each name safe, up to the number of parts allowed', () => {
    expect(isSafeIdPath('proj/core', 3)).toBe(true);
    expect(isSafeIdPath('human/proj/core', 3)).toBe(true);
    for (const bad of ['a/b/c/d', 'a//b', '/a', 'a/', 'a/../b', '..', '']) expect(isSafeIdPath(bad, 3), bad).toBe(false);
    expect(() => safeIdPath('a/../b', 3, 'agent')).toThrow(/not a valid agent id/);
  });
});

describe('protocol ids', () => {
  let root: string;
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'safe-id-proto-')));
    fs.mkdirSync(path.join(root, '.paradigm', 'protocols'), { recursive: true });
    fs.writeFileSync(path.join(root, 'outside.protocol'), 'id: P-outside\nname: outside\nsteps: []\n');
    fs.writeFileSync(path.join(root, '.paradigm', 'protocols', 'real.protocol'), 'id: P-real\nname: real\nsteps: []\n');
  });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('a protocol id that climbs reads no file and updates none', async () => {
    const before = fs.readFileSync(path.join(root, 'outside.protocol'), 'utf8');
    expect(await loadProtocol(root, 'P-../../outside')).toBeNull();
    expect(await loadProtocol(root, '../../outside')).toBeNull();
    expect(await updateProtocol(root, 'P-../../outside', { description: 'changed' })).toBe(false);
    expect(fs.readFileSync(path.join(root, 'outside.protocol'), 'utf8')).toBe(before);
    expect((await loadProtocol(root, 'P-real'))?.name).toBe('real');
  });
});
