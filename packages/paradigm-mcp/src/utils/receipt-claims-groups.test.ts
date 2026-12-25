// @keeps the claim check's time and commit rules: commits and dirty files count from the agent's start, a rename is a deletion, a cut list is not failed
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import { execFileSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import { sessionFileByLegacyName } from './session-state.js';
import { checkClaims, type ClaimResult, type RunItems } from './receipt-claims.js';

const SID = 'sess-groups';
const AID = 'ag-groups';
const NOW = (): number => Math.floor(Date.now() / 1000);
let root: string;

const state = (name: string): string => {
  const f = sessionFileByLegacyName(root, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  return f;
};
const write = (rel: string, content: string): void => {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-C', root, ...args], { encoding: 'utf8' }).trim();
const head = (): string => git('rev-parse', 'HEAD');
/** A commit whose committer date is `epoch` (a commit a pull brought in, or one the run made at a given time). */
const commitAt = (msg: string, epoch: number): void => {
  git('add', '-A');
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-C', root, 'commit', '-qm', msg], {
    env: { ...process.env, GIT_COMMITTER_DATE: `${epoch} +0000`, GIT_AUTHOR_DATE: `${epoch} +0000` },
  });
};
const baseline = (h: string, dirty: string[] = []): void =>
  fs.writeFileSync(state(`${SID}.${AID}.bash-baseline`), [`#dir ${root}`, '#map A ', `#head ${h}`, ...dirty].join('\n') + '\n');
/** The agent's start file: `first <epoch>` at the first start, its mtime set to that start. */
const started = (epoch: number): void => {
  const f = state(`${SID}.started.${AID}`);
  fs.writeFileSync(f, `first ${epoch}\n`);
  fs.utimesSync(f, epoch, epoch);
};
const brief = (files: string[]): RunItems =>
  ({ run: 'r-1a1a1a1a', agentType: 'paradigm:builder', files, taskFiles: files, items: [{ id: 'c1', kind: 'role', trace: 'diff' }], checks: [] });
const claim = (evidence: string, files: string[], cut = false): ClaimResult =>
  checkClaims({ rootDir: root, sessionId: SID, agentId: AID, brief: brief(files), items: [{ id: 'c1', status: 'done', evidence, ...(cut ? { evidenceCut: true as const } : {}) }] });

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-groups-')));
  git('init', '-q');
  write('src/a.ts', 'export const a = 1;\n');
  write('src/b.ts', 'export const b = 1;\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('T1: the run\'s commits count from its start; the first baseline HEAD is the start of the range', () => {
  it('a commit made after the start is held; a commit from before the start (a pull) fails as a false claim', () => {
    const now = NOW();
    commitAt('base', now - 7200);
    baseline(head());
    started(now - 60);
    write('src/old.ts', 'export {};\n');
    commitAt('brought in by a pull', now - 3600); // committed before the start
    write('src/new.ts', 'export {};\n');
    commitAt('the run', now - 10);                 // committed after the start
    fs.appendFileSync(state(`${SID}.${AID}.bash-baseline`), `#head ${head()}\n`);
    expect(claim('changed src/new.ts', ['src/new.ts']).claims.held).toBe(1);
    expect(claim('changed src/old.ts', ['src/old.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'old.ts' }]);
  });

  it('the first #head is the range start: a commit made by the run before a second #head is still held', () => {
    commitAt('base', NOW() - 7200);
    baseline(head());
    write('src/a.ts', 'export const a = 2;\n');
    commitAt('first command', NOW() - 10);
    fs.appendFileSync(state(`${SID}.${AID}.bash-baseline`), `#head ${head()}\n`);
    write('src/b.ts', 'export const b = 2;\n');
    commitAt('second command', NOW() - 5);
    fs.appendFileSync(state(`${SID}.${AID}.bash-baseline`), `#head ${head()}\n`);
    expect(claim('changed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/b.ts', ['src/b.ts']).claims.held).toBe(1);
    expect(claim('changed src/a.ts', ['src/a.ts']).failures).toEqual([]);
  });
});

describe('T1b: history rewritten, left behind or merged', () => {
  const unchanged = (f: string) => [{ item: 'c1', code: 'file-unchanged', target: f }];
  const noteHead = (): void => fs.appendFileSync(state(`${SID}.${AID}.bash-baseline`), `#head ${head()}\n`);

  it('an amended commit: only the file the run added counts, not the ones the commit already held', () => {
    commitAt('holds a.ts and b.ts', NOW() - 7200);
    baseline(head());
    started(NOW() - 60);
    write('src/z.ts', 'export {};\n');
    git('add', '-A');
    git('commit', '-q', '--amend', '--no-edit');
    noteHead();
    expect(claim('changed src/z.ts', ['src/z.ts']).claims.held).toBe(1);
    expect(claim('changed src/a.ts', ['src/a.ts']).failures).toEqual(unchanged('a.ts'));
  });

  it('a rebase: the replayed commits are not this run\'s changes', () => {
    commitAt('base', NOW() - 7200);
    const main = git('rev-parse', '--abbrev-ref', 'HEAD');
    git('checkout', '-qb', 'topic');
    write('src/topic.ts', 'export {};\n');
    commitAt('topic work from before', NOW() - 7000);
    git('checkout', '-q', main);
    write('src/main.ts', 'export {};\n');
    commitAt('main moved', NOW() - 6900);
    git('checkout', '-q', 'topic');
    baseline(head());
    started(NOW() - 60);
    git('rebase', '-q', main);
    noteHead();
    expect(claim('changed src/topic.ts', ['src/topic.ts']).failures).toEqual(unchanged('topic.ts'));
  });

  it('committed on a branch, then switched back: held; a file no commit touched fails', () => {
    commitAt('base', NOW() - 7200);
    const main = git('rev-parse', '--abbrev-ref', 'HEAD');
    baseline(head());
    started(NOW() - 60);
    git('checkout', '-qb', 'fix-a');
    write('src/a.ts', 'export const a = 2;\n');
    commitAt('the fix', NOW() - 10);
    noteHead();
    git('checkout', '-q', main);
    noteHead();
    expect(claim('changed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/b.ts', ['src/b.ts']).failures).toEqual(unchanged('b.ts'));
  });

  it('a merge conflict resolved by the run: the resolved file is held, a file the merge brought in fails', () => {
    commitAt('base', NOW() - 7200);
    const main = git('rev-parse', '--abbrev-ref', 'HEAD');
    git('checkout', '-qb', 'other');
    write('src/a.ts', 'export const a = "other";\n');
    write('src/brought.ts', 'export {};\n');
    commitAt('other side', NOW() - 7000);
    git('checkout', '-q', main);
    write('src/a.ts', 'export const a = "main";\n');
    commitAt('main side', NOW() - 6900);
    baseline(head());
    started(NOW() - 60);
    expect(() => git('merge', '-q', 'other')).toThrow();
    write('src/a.ts', 'export const a = "both";\n');
    commitAt('merged', NOW() - 5);
    noteHead();
    expect(claim('changed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/brought.ts', ['src/brought.ts']).failures).toEqual(unchanged('brought.ts'));
  });

  it('a source file in a folder the hook never lists (docs/, a dot-folder), dirty before the run: a claim of a change fails', () => {
    commitAt('base', NOW() - 7200);
    write('.storybook/main.ts', 'export {};\n');
    write('docs/example.ts', 'export {};\n');
    baseline(head());
    started(NOW() + 60);
    expect(claim('changed .storybook/main.ts', ['.storybook/main.ts']).failures).toEqual(unchanged('main.ts'));
    expect(claim('changed docs/example.ts', ['docs/example.ts']).failures).toEqual(unchanged('example.ts'));
  });
});

describe('a baseline whose start commit cannot be read', () => {
  it('an unchanged-looking file is unverifiable, not failed: a commit since then cannot be ruled out', () => {
    write('src/a.ts', 'export const a = 1;\n');
    commitAt('base', NOW() - 7200);
    fs.writeFileSync(state(`${SID}.${AID}.bash-baseline`), 'src/other.ts\n');
    started(NOW() - 60);
    expect(claim('changed src/a.ts', ['src/a.ts'])).toMatchObject({ failures: [], claims: { held: 0, unverifiable: 1 } });
    // the same claim with a readable start commit fails
    baseline(head());
    expect(claim('changed src/a.ts', ['src/a.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'a.ts' }]);
  });
});

describe('T2: a file dirty at the baseline is this run\'s only when changed at or after the start, per file', () => {
  const dirtyBaseline = (): void => {
    write('src/a.ts', 'export const a = 9;\n'); // dirty before the run
    baseline(head(), ['src/a.ts']);
  };

  it('written after the start: held; and a clean file beside it that the run did not change still fails', () => {
    commitAt('base', NOW() - 7200);
    dirtyBaseline();
    started(NOW() - 60);
    write('src/a.ts', 'export const a = 10;\n'); // written now, after the start
    expect(claim('changed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/b.ts', ['src/b.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'b.ts' }]);
  });

  it('not changed since the start (the start is a minute after the write): a claim of a change fails', () => {
    commitAt('base', NOW() - 7200);
    dirtyBaseline();
    started(NOW() + 60);
    expect(claim('changed src/a.ts', ['src/a.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'a.ts' }]);
  });

  it('a file moved in by the run with an old mtime (mv keeps it) is still this run\'s: its ctime is the write time', () => {
    commitAt('base', NOW() - 7200);
    dirtyBaseline();
    started(NOW() - 60);
    write('src/a.ts', 'export const a = 11;\n');
    const old = new Date((NOW() - 7200) * 1000);
    fs.utimesSync(path.join(root, 'src', 'a.ts'), old, old); // the mtime is old; the ctime is now
    expect(claim('changed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/b.ts', ['src/b.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'b.ts' }]);
  });

  it('no start time: a claim about that file is unverifiable, and a claim about a clean file beside it still fails', () => {
    commitAt('base', NOW() - 7200);
    dirtyBaseline();
    const about = claim('changed src/a.ts', ['src/a.ts']);
    expect(about.failures).toEqual([]);
    expect(about.claims).toMatchObject({ held: 0, failed: 0, unverifiable: 1 });
    expect(claim('changed src/b.ts', ['src/b.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'b.ts' }]);
  });
});

describe('T5: a dirty file the baseline does not list (a test, a doc, a JSON file) gets the same time check', () => {
  const testDirty = (): void => {
    commitAt('base', NOW() - 7200);
    write('tests/t.test.ts', 'it.skip\n'); // dirty before the run, not in the baseline
    baseline(head());
  };
  it('no start time: unverifiable, not held', () => {
    testDirty();
    expect(claim('changed tests/t.test.ts', ['tests/t.test.ts']).claims).toMatchObject({ held: 0, unverifiable: 1 });
  });
  it('the start is after the file was written: a claim of a change fails', () => {
    testDirty();
    started(NOW() + 60);
    expect(claim('changed tests/t.test.ts', ['tests/t.test.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 't.test.ts' }]);
  });
  it('the start is before the file was written by the run: held', () => {
    testDirty();
    started(NOW() - 60);
    write('tests/t.test.ts', 'it("ran", () => {});\n');
    expect(claim('changed tests/t.test.ts', ['tests/t.test.ts']).claims.held).toBe(1);
  });
});

describe('T3: a committed rename is a deletion of the old path (--no-renames)', () => {
  it('the removed path holds; a file the commit did not touch still fails', () => {
    commitAt('base', NOW() - 7200);
    baseline(head());
    git('mv', 'src/a.ts', 'src/z.ts');
    commitAt('rename', NOW() - 10);
    fs.appendFileSync(state(`${SID}.${AID}.bash-baseline`), `#head ${head()}\n`);
    expect(claim('removed src/a.ts', ['src/a.ts']).failures).toEqual([]);
    expect(claim('removed src/a.ts', ['src/a.ts']).claims.held).toBe(1);
    expect(claim('changed src/b.ts', ['src/b.ts']).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'b.ts' }]);
  });
});

describe('T4: a line cut at the evidence limit is not failed for an extra file; a complete line still fails for one', () => {
  it('cut before its last file: the unnamed changed file is unverifiable', () => {
    fs.writeFileSync(state(`${SID}.${AID}.briefs`), 'write 1 edit src/a.ts\nwrite 1 edit src/b.ts\n');
    expect(claim('changed src/a.ts and src/', ['src/a.ts'], true).failures).toEqual([]);
  });
  it('a complete line that names one file while a second was written: that second file fails', () => {
    fs.writeFileSync(state(`${SID}.${AID}.briefs`), 'write 1 edit src/a.ts\nwrite 1 edit src/b.ts\n');
    expect(claim('changed src/a.ts only', ['src/a.ts']).failures).toEqual([{ item: 'c1', code: 'extra-files', target: 'b.ts' }]);
  });
});
