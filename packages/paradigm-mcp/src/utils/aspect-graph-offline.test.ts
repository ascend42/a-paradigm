// @covers #AspectGraph:drift-offline-checker
/**
 * The offline drift check (the loop builtin) and the baselines a reindex keeps. An anchor the check cannot judge is
 * unverified, never clean or modified: a line range the file does not have (out-of-range), a file it cannot read
 * (unreadable), or a changed anchor whose text is elsewhere in the file (needs-git). A changed anchor whose text is
 * gone is modified, in a git project or not. A reindex keeps the baseline of every anchor it did not change.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { spawnSync } from 'child_process';
import type { SymbolEntry } from '@a-company/premise-core';
import { parseAnchorString } from '@a-company/premise-core';
import { openAspectGraph, closeAspectGraph, materializeAspects, checkDrift } from './aspect-graph.js';

const LINES = Array.from({ length: 12 }, (_, i) => `const v${i + 1} = ${i + 1};`).join('\n') + '\n';
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-offline-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), LINES);
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function aspect(anchors: string[]): SymbolEntry {
  return {
    id: 'purpose-aspect-alpha',
    symbol: '~alpha',
    type: 'aspect',
    source: 'purpose',
    filePath: path.join(root, '.purpose'),
    data: {},
    description: 'alpha',
    references: [],
    referencedBy: [],
    anchors: anchors.map((a) => parseAnchorString(a)),
  } as SymbolEntry;
}

/** A reindex: the aspect graph is rebuilt from the anchors, with the project root, and saved. */
async function reindex(anchors: string[]): Promise<void> {
  const db = await openAspectGraph(root);
  materializeAspects(db, [aspect(anchors)], root);
  closeAspectGraph(db, root);
}

/** The first drift check records each anchor's baseline and saves it (the MCP tool and the CLI do). */
async function recordBaseline(): Promise<void> {
  const db = await openAspectGraph(root);
  checkDrift(db, root, undefined, false);
  closeAspectGraph(db, root);
}

/** The read-only check the loop builtin runs: nothing is saved. */
async function offline() {
  const db = await openAspectGraph(root);
  try {
    return checkDrift(db, root, undefined, false, 0.7, 0.85, { offline: true });
  } finally {
    closeAspectGraph(db);
  }
}

async function baselineOf(): Promise<string | null> {
  const db = await openAspectGraph(root);
  try {
    const r = db.exec('SELECT content_hash FROM anchors')[0];
    return (r?.values[0]?.[0] as string | null) ?? null;
  } finally {
    closeAspectGraph(db);
  }
}

function gitInit(): void {
  const g = (args: string[]) =>
    spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });
  g(['init', '-q']);
  g(['add', '-A']);
  g(['commit', '-q', '-m', 'base']);
}

describe('the offline drift check judges only what it can see', () => {
  it('a whole-file anchor is unverified (out-of-range), never clean', async () => {
    await reindex(['src/a.ts']);
    await recordBaseline();
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'unverified', unverified: 'out-of-range' });
  });

  it('a line range past the end of the file is unverified (out-of-range), never clean', async () => {
    await reindex(['src/a.ts:500-510']);
    await recordBaseline();
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'unverified', unverified: 'out-of-range' });
  });

  it('an anchor that names a folder is unverified (unreadable), never modified', async () => {
    fs.mkdirSync(path.join(root, 'src', 'dir'));
    await reindex(['src/dir:1-2']);
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'unverified', unverified: 'unreadable' });
  });

  it('a changed anchor whose text is gone is modified, in a git project', async () => {
    gitInit();
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), LINES.replace('const v3 = 3;', 'const v3 = 33;').replace('const v4 = 4;', 'const v4 = 44;'));
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'modified', drifted: true });
  });

  it('a changed anchor whose text is gone is modified, outside git too', async () => {
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), LINES.replace('const v3 = 3;', 'const v3 = 33;').replace('const v4 = 4;', 'const v4 = 44;'));
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'modified', drifted: true });
  });

  it('a changed anchor whose text moved elsewhere in the file needs git, in a git project', async () => {
    gitInit();
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), `new top\nnew second\n${LINES}`);
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'unverified', unverified: 'needs-git' });
  });

  it('a changed anchor whose text moved elsewhere in the file needs git, outside git too', async () => {
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), `new top\nnew second\n${LINES}`);
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'unverified', unverified: 'needs-git' });
  });
});

describe('a reindex keeps the baselines it did not change', () => {
  it('an unchanged anchor keeps its baseline across a reindex', async () => {
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    const before = await baselineOf();
    expect(before).not.toBeNull();
    await reindex(['src/a.ts:3-5']);
    expect(await baselineOf()).toBe(before);
    const [r] = await offline();
    expect(r).toMatchObject({ status: 'clean' });
  });

  it('a new anchor takes the text it has at the reindex', async () => {
    await reindex(['src/a.ts:3-5']);
    expect(await baselineOf()).toBe(sha(LINES.split('\n').slice(2, 5).join('\n')));
  });

  it('an anchor moved to new lines takes the text at its new lines', async () => {
    await reindex(['src/a.ts:3-5']);
    await recordBaseline();
    await reindex(['src/a.ts:4-6']);
    expect(await baselineOf()).toBe(sha(LINES.split('\n').slice(3, 6).join('\n')));
  });
});
