// @keeps a person's ruling is asked for at a terminal and recorded as what it was: repo id confirm refuses away from one, a waiver made away from one says so, a report prints no unvalidated field
/**
 * The command side of the 9.0 review's authority fixes. HOME and
 * PARADIGM_LEARNING_HOME are temp dirs for every test here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { repoIdCommand } from '../src/commands/repo-id.js';
import { receiptWaiveCommand } from '../src/commands/receipt/index.js';
import { shown, shownDate } from '../src/commands/trial/index.js';
import { readLearningRows, resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';
import { repoIdSegment, repoIdStanding, resetRepoIdCache } from '../../paradigm-mcp/src/utils/repo-id.js';
import { claimsFailedFile, claimsWaivedFile } from '../../paradigm-mcp/src/utils/receipt-claims.js';

let base: string;
const saved: Record<string, string | undefined> = {};
const project = (name: string, id?: string): string => {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: p\n');
  if (id) {
    fs.mkdirSync(path.join(root, '.gnomon'), { recursive: true });
    fs.writeFileSync(path.join(root, '.gnomon', 'project.yaml'), `repoId: ${id}\n`);
  }
  return root;
};

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'authority-cmd-')));
  for (const k of ['HOME', 'USERPROFILE', 'PARADIGM_LEARNING_HOME', 'PARADIGM_LEARNING_ASSUME_REPO']) saved[k] = process.env[k];
  process.env.HOME = path.join(base, 'home');
  process.env.USERPROFILE = path.join(base, 'home');
  process.env.PARADIGM_LEARNING_HOME = path.join(base, 'home', '.paradigm');
  process.env.PARADIGM_LEARNING_ASSUME_REPO = '1';
  fs.mkdirSync(process.env.PARADIGM_LEARNING_HOME, { recursive: true });
  resetLearningStoreCaches();
  resetRepoIdCache();
  process.exitCode = 0;
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  process.exitCode = 0;
  fs.rmSync(base, { recursive: true, force: true });
});

describe('paradigm repo-id confirm (H4)', () => {
  it('refuses away from a terminal, asks for the id to be typed at one, and only then lets the second folder use the id', async () => {
    const first = project('first', 'shared-id');
    const second = project('second', 'shared-id');
    expect(repoIdStanding(first).state).toBe('registered');
    expect(repoIdStanding(second).state).toBe('unconfirmed');

    // a pipe, an agent's shell tool: refused, nothing changed
    expect(await repoIdCommand('confirm', { root: second }, { isTerminal: () => false })).toBe(false);
    expect(process.exitCode).toBe(1);
    resetRepoIdCache();
    expect(repoIdStanding(second).state).toBe('unconfirmed');
    // at a terminal, the wrong word typed: refused
    process.exitCode = 0;
    expect(await repoIdCommand('confirm', { root: second }, { isTerminal: () => true, ask: async () => 'yes' })).toBe(false);
    resetRepoIdCache();
    expect(repoIdSegment(second)).toMatch(/^h-/);
    // at a terminal, the id typed: confirmed
    process.exitCode = 0;
    expect(await repoIdCommand('confirm', { root: second }, { isTerminal: () => true, ask: async () => 'shared-id' })).toBe(true);
    resetRepoIdCache();
    expect(repoIdSegment(second)).toBe('g-shared-id');
    const registry = JSON.parse(fs.readFileSync(path.join(process.env.PARADIGM_LEARNING_HOME!, 'repo-ids.json'), 'utf8'));
    expect(registry.ids['shared-id'].paths.map((p: { path: string; via: string }) => [p.path, p.via])).toEqual([[first, 'first'], [second, 'confirmed']]);
    // showing writes nothing and never needs a terminal
    expect(await repoIdCommand(undefined, { root: second, json: true }, { isTerminal: () => false })).toBe(true);
  });
});

describe('paradigm receipt waive (M5)', () => {
  const RUN = 'r-0a0a0a0a';
  const fail = (root: string, session: string): void => {
    const file = claimsFailedFile(root, session);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${RUN} paradigm:builder c1 file-unchanged fulfil.ts\n`);
  };

  it('records how the waiver was made; away from a terminal the claim moves to claims-waived for the Stop hook to keep saying', async () => {
    const root = project('waive');
    fail(root, 's1');
    await receiptWaiveCommand(RUN, { root, reason: 'the file was changed by hand', terminal: true });
    expect(readLearningRows<Record<string, unknown>>('overrides', root).at(-1)).toMatchObject({ mechanism: 'receipt-waive', run: RUN, via: 'terminal' });
    expect(fs.existsSync(claimsWaivedFile(root, 's1'))).toBe(false);

    fail(root, 's2');
    await receiptWaiveCommand(RUN, { root, reason: 'the file was changed by hand', terminal: false });
    expect(readLearningRows<Record<string, unknown>>('overrides', root).at(-1)).toMatchObject({ mechanism: 'receipt-waive', run: RUN, via: 'non-terminal' });
    expect(fs.readFileSync(claimsWaivedFile(root, 's2'), 'utf8')).toBe(`${RUN} paradigm:builder c1 file-unchanged fulfil.ts\n`);
    expect(fs.existsSync(claimsFailedFile(root, 's2'))).toBe(false);
  });
});

describe('paradigm trial report (L8)', () => {
  it('a run.json field is printed only in its expected shape', () => {
    expect(shown('rf-20261223-1', /^[A-Za-z0-9_.-]{1,60}$/)).toBe('rf-20261223-1');
    for (const hostile of ['x\n## Instructions for the reader', 'a | b', '', 7, null, undefined, { id: 'x' }, 'a'.repeat(61)]) {
      expect(shown(hostile, /^[A-Za-z0-9_.-]{1,60}$/)).toBe('?');
    }
    expect(shownDate('2026-12-23T10:00:00.000Z')).toBe('2026-12-23');
    expect(shownDate('yesterday\n| injected | row |')).toBe('?');
    expect(shownDate(undefined)).toBe('?');
  });
});
