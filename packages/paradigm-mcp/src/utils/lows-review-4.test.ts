// @keeps a repoId named like an Object member is an ordinary id, refactor is read-only only for a scope with quick or status alone, and the university scan reads nothing through a linked folder
/**
 * Fourth security check, the low items: L1 (repo-id), L5 (read-only-commands),
 * L6 (university-core scan). Real symbolic links; every target is a temp folder.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { rebuildUniversityIndex, countPackEntries } from '@a-company/university-core';
import './university-core-writer.js';
import { confirmRepoId, readRepoIdRegistry, repoIdRegistryFile, repoIdStanding, resetRepoIdCache, registryKeyOf } from './repo-id.js';
import { READ_ONLY_WHEN } from './read-only-commands.js';

let tmp: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lows-4-')));
  fs.mkdirSync(path.join(tmp, 'home'));
  process.env.HOME = path.join(tmp, 'home');
  process.env.USERPROFILE = path.join(tmp, 'home');
  delete process.env.PARADIGM_LEARNING_HOME;
  resetRepoIdCache();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetRepoIdCache();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('L1: a repoId that names an Object member', () => {
  for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    it(`repoId: ${id} is read as an id like any other and nothing throws`, () => {
      const root = path.join(tmp, `p-${id.replace(/_/g, 'u')}`);
      fs.mkdirSync(path.join(root, '.gnomon'), { recursive: true });
      fs.writeFileSync(path.join(root, '.gnomon', 'project.yaml'), `repoId: ${id}\n`);
      let standing: ReturnType<typeof repoIdStanding> | undefined;
      expect(() => { standing = repoIdStanding(root); }).not.toThrow();
      expect(standing!.supplied).toBe(id);
      expect(['registered', 'confirmed']).toContain(standing!.state);
      expect(() => confirmRepoId(root)).not.toThrow();
      const reg = readRepoIdRegistry(repoIdRegistryFile());
      expect(reg).not.toBeNull();
      expect(Object.prototype.hasOwnProperty.call(reg!.ids, id)).toBe(true);
      expect(Array.isArray(reg!.ids[id]!.paths)).toBe(true);
      expect(registryKeyOf(reg!, id)).toBe(id);
      // a second folder presenting the same id is not let in by an inherited member
      const other = path.join(tmp, `q-${id.replace(/_/g, 'u')}`);
      fs.mkdirSync(path.join(other, '.gnomon'), { recursive: true });
      fs.writeFileSync(path.join(other, '.gnomon', 'project.yaml'), `repoId: ${id}\n`);
      resetRepoIdCache();
      expect(repoIdStanding(other).state).toBe('unconfirmed');
    });
  }
});

describe('L5: when `refactor` is read-only', () => {
  const rule = READ_ONLY_WHEN.refactor!;
  it('a scope with quick (either order), --quick or --plan with at most a scope, and status alone', () => {
    for (const [args, opts] of [
      [['quick'], {}], [['project', 'quick'], {}], [['quick', 'tests'], {}], [['src', 'quick'], {}], [['#thing', 'quick'], {}],
      [['ledger'], { plan: true }], [[], { quick: true }], [['src'], { quick: true }], [['status'], {}],
    ] as Array<[string[], Record<string, unknown>]>) expect(rule(args, opts), JSON.stringify([args, opts])).toBe(true);
  });
  it('anything that writes is not: --apply, close, continue, another depth, or extra words around quick or status', () => {
    for (const [args, opts] of [
      [['quick'], { apply: true }], [['src', 'quick'], { apply: true }], [['status'], { apply: true }],
      [['close', 'quick'], {}], [['quick', 'close'], {}], [['continue', 'quick'], {}], [['continue'], { quick: true }], [['close'], { plan: true }],
      [['status', 'close'], {}], [['close', 'status'], {}], [['status', 'continue'], {}],
      [['deep', 'quick'], {}], [['quick', 'deep'], {}], [['src', 'tests', 'quick'], {}], [['quick', 'quick'], {}],
      [['src'], {}], [[], {}], [['deep'], {}], [['close'], {}], [['continue'], {}],
    ] as Array<[string[], Record<string, unknown>]>) expect(rule(args, opts), JSON.stringify([args, opts])).toBe(false);
  });
});

describe('L6: the university scan and a linked content folder', () => {
  it('reads no entry through a linked content folder or a linked notes folder, and through a linked file', () => {
    const root = path.join(tmp, 'project');
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(path.join(root, '.paradigm', 'university'), { recursive: true });
    fs.mkdirSync(path.join(outside, 'notes'), { recursive: true });
    fs.writeFileSync(path.join(outside, 'notes', 'n-secret.md'), '---\nid: n-secret\ntitle: Not this project\ntype: note\n---\nbody\n');
    fs.symlinkSync(outside, path.join(root, '.paradigm', 'university', 'content'));
    expect(countPackEntries(path.join(root, '.paradigm', 'university'))).toBe(0);
    expect(rebuildUniversityIndex(root).entries).toEqual([]);
    expect(fs.readFileSync(path.join(root, '.paradigm', 'university', 'index.yaml'), 'utf8')).not.toContain('n-secret');
    // a real content folder with a linked notes folder, and with one linked file
    fs.unlinkSync(path.join(root, '.paradigm', 'university', 'content'));
    fs.mkdirSync(path.join(root, '.paradigm', 'university', 'content'));
    fs.symlinkSync(path.join(outside, 'notes'), path.join(root, '.paradigm', 'university', 'content', 'notes'));
    expect(rebuildUniversityIndex(root).entries).toEqual([]);
    fs.unlinkSync(path.join(root, '.paradigm', 'university', 'content', 'notes'));
    fs.mkdirSync(path.join(root, '.paradigm', 'university', 'content', 'notes'));
    fs.writeFileSync(path.join(root, '.paradigm', 'university', 'content', 'notes', 'n-own.md'), '---\nid: n-own\ntitle: Own\ntype: note\n---\nbody\n');
    fs.symlinkSync(path.join(outside, 'notes', 'n-secret.md'), path.join(root, '.paradigm', 'university', 'content', 'notes', 'n-linked.md'));
    expect(rebuildUniversityIndex(root).entries.map((e) => e.id)).toEqual(['n-own']);
  });
});
