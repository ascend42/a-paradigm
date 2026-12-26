// @covers #AspectGraph:drift-offline-checker
/**
 * A live drift check that heals a shifted anchor moves the anchor's lines in the database only when the .purpose file was
 * really patched: the database and the .purpose file never disagree about where an anchor is.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import type { SymbolEntry } from '@a-company/premise-core';
import { parseAnchorString } from '@a-company/premise-core';
import { openAspectGraph, closeAspectGraph, materializeAspects, checkDrift } from './aspect-graph.js';

const LINES = Array.from({ length: 12 }, (_, i) => `const v${i + 1} = ${i + 1};`).join('\n') + '\n';

let root: string;

const git = (args: string[]) =>
  spawnSync('git', ['-c', 'user.name=checker', '-c', 'user.email=checker@example.invalid', ...args], { cwd: root, encoding: 'utf8' });

function aspect(): SymbolEntry {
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
    anchors: [parseAnchorString('src/a.ts:3-4')],
  } as SymbolEntry;
}

/** Two lines inserted above the anchor, committed: the anchor's text is now at lines 5-6. */
function shiftAndCommit(): void {
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const top = 0;\nconst top2 = 0;\n' + LINES);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'shift']);
}

/** A git project with the anchor at 3-4 of src/a.ts, its aspect in .purpose, and a rebuilt database. */
async function project(purposeText: string): Promise<void> {
  fs.writeFileSync(path.join(root, '.purpose'), purposeText);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), LINES);
  git(['init', '-q']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'base']);
  const db = await openAspectGraph(root);
  materializeAspects(db, [aspect()], root);
  closeAspectGraph(db, root);
}

async function anchorLines(): Promise<{ start: number; end: number }> {
  const db = await openAspectGraph(root);
  const row = db.exec('SELECT start_line, end_line FROM anchors')[0].values[0];
  closeAspectGraph(db, root);
  return { start: row[0] as number, end: row[1] as number };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-heal-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a healed anchor moves in the database only when its .purpose file was patched', () => {
  it('a shifted anchor is healed in both the database and the .purpose file', async () => {
    await project('name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:3-4\n');
    shiftAndCommit();
    const db = await openAspectGraph(root);
    const [result] = checkDrift(db, root, undefined, true);
    closeAspectGraph(db, root);
    expect(result).toMatchObject({ status: 'shifted', autoHealed: true, suggestedStart: 5, suggestedEnd: 6 });
    expect(await anchorLines()).toEqual({ start: 5, end: 6 });
    expect(fs.readFileSync(path.join(root, '.purpose'), 'utf8')).toContain('src/a.ts:5-6');
  });

  it('a shifted anchor whose .purpose text cannot be patched keeps its database lines, and is not reported healed', async () => {
    await project('name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:3-4\n');
    // the .purpose file now says something the database does not: the healer cannot find the anchor to patch
    fs.writeFileSync(path.join(root, '.purpose'), 'name: t\naspects:\n  ~alpha:\n    description: alpha\n    anchors:\n      - src/a.ts:30-40\n');
    shiftAndCommit();
    const db = await openAspectGraph(root);
    const [result] = checkDrift(db, root, undefined, true);
    closeAspectGraph(db, root);
    expect(result.autoHealed).toBe(false);
    expect(await anchorLines()).toEqual({ start: 3, end: 4 });
    expect(fs.readFileSync(path.join(root, '.purpose'), 'utf8')).toContain('src/a.ts:30-40');
  });
});
