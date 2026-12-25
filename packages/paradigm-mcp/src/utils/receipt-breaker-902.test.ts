// @covers $receipt-claim-hold:truthful-receipt-is-not-failed
// @keeps receipt sequences the other 9.0.2 tests do not hold: shell commits, files dirty before a run, renames, long lists, real keep-out wording
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import { execFileSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import { sessionFileByLegacyName } from './session-state.js';
import { candidateTokens } from './brief-start.js';
import { ingestReceipt, type IngestInput, type IngestResult } from './receipt.js';
import { readLearningRows, resetLearningStoreCaches } from './learning-stores.js';
import { checkClaims, claimsFailedFile, readFailedClaims, type ClaimResult, type RunItems } from './receipt-claims.js';

const SID = 'sess-breaker';
const AID = 'ag-breaker';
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
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-C', root, ...args], { encoding: 'utf8' }).trim();
const head = (): string => git('rev-parse', 'HEAD');
const commit = (msg: string): void => { git('add', '-A'); git('commit', '-qm', msg); };
/** The baseline as the PreToolUse Bash hook writes it: source and .purpose files already dirty. */
const baseline = (h: string, dirty: string[] = [], agent = AID): void =>
  fs.writeFileSync(state(`${SID}.${agent}.bash-baseline`), [`#dir ${root}`, '#map A ', `#head ${h}`, ...dirty].join('\n') + '\n');
/** What the PostToolUse Bash hook appends once a command moved HEAD (paradigm-resolve.sh _pm_bash_detect). */
const headMoved = (agent = AID): void => fs.appendFileSync(state(`${SID}.${agent}.bash-baseline`), `#head ${head()}\n`);
const wrote = (files: string[], agent = AID): void => fs.writeFileSync(state(`${SID}.${agent}.briefs`), files.map((f) => `write 1 edit ${f}\n`).join(''));

const brief = (files: string[], trace: 'diff' | 'purpose' | 'file' = 'diff', extra: Partial<RunItems> = {}): RunItems =>
  ({ run: 'r-1a1a1a1a', agentType: 'paradigm:builder', files, taskFiles: files, items: [{ id: 'c1', kind: 'role', trace }], checks: [], ...extra });
const claim = (evidence: string, b: RunItems, cut = false): ClaimResult =>
  checkClaims({ rootDir: root, sessionId: SID, agentId: AID, brief: b, items: [{ id: 'c1', status: 'done', evidence, ...(cut ? { evidenceCut: true as const } : {}) }] });

beforeEach(() => {
  resetLearningStoreCaches();
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-breaker-')));
  write('src/a.ts', 'export const a = 1;\n');
  write('src/b.ts', 'export const b = 1;\n');
  write('src/.purpose', 'name: src\n');
  git('init', '-q');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('a true claim about a commit a shell command made', () => {
  it('two files changed and committed in one command: the second one is held after the hook noted the new HEAD', () => {
    commit('base');
    baseline(head());
    write('src/a.ts', 'export const a = 2;\n');
    write('src/b.ts', 'export const b = 2;\n');
    commit('by the run');
    wrote(['src/a.ts']); // the hook logs the first file it finds, and appends the new HEAD
    headMoved();
    expect(claim('changed src/b.ts', brief(['src/a.ts', 'src/b.ts'])).failures).toEqual([]);
  });

  it('a .purpose edited through a tool and committed by the run is held', () => {
    commit('base');
    baseline(head());
    write('src/.purpose', 'name: src\ndescription: more\n');
    commit('by the run');
    headMoved();
    expect(claim('updated src/.purpose', brief(['src/a.ts'], 'purpose')).failures).toEqual([]);
  });

  it('the first commit of a repository that had none', () => {
    baseline('(initial)', ['src/a.ts', 'src/b.ts', 'src/.purpose']);
    write('src/a.ts', 'export const a = 2;\n');
    commit('first');
    expect(claim('changed src/a.ts', brief(['src/a.ts'])).failures).toEqual([]);
  });

  it('a file renamed away in a commit is a deleted file, not a missing one', () => {
    commit('base');
    baseline(head());
    git('mv', 'src/a.ts', 'src/z.ts');
    commit('rename');
    expect(claim('removed src/a.ts', brief(['src/a.ts'])).failures).toEqual([]);
  });

  it('on a detached HEAD, with the project in a subfolder, a committed change is held and an untouched file fails', () => {
    write('pkg/src/x y.ts', 'export {};\n');
    write('pkg/src/c.ts', 'export {};\n');
    write('pkg/src/d.ts', 'export {};\n');
    commit('base');
    git('checkout', '-q', '--detach');
    const top = root;
    try {
      root = path.join(top, 'pkg');
      baseline(head());
      write('src/c.ts', 'export const c = 2;\n');
      commit('by the run');
      expect(claim('changed src/c.ts', brief(['src/c.ts'])).claims.held).toBe(1);
      expect(claim('changed src/d.ts', brief(['src/d.ts'])).failures).toEqual([{ item: 'c1', code: 'file-unchanged', target: 'd.ts' }]);
    } finally { root = top; }
  });
});

describe('a file already dirty when the run began', () => {
  it('changed again by a shell command: a true claim does not fail', () => {
    commit('base');
    write('src/a.ts', 'export const a = 2;\n');
    baseline(head(), ['src/a.ts']);
    write('src/a.ts', 'export const a = 3;\n');
    expect(claim('changed src/a.ts', brief(['src/a.ts'])).failures).toEqual([]);
  });

  it('put back to its committed content by the run: a true claim does not fail', () => {
    commit('base');
    write('src/a.ts', 'export const a = 2;\n');
    baseline(head(), ['src/a.ts']);
    git('checkout', '--', 'src/a.ts');
    expect(claim('reverted src/a.ts', brief(['src/a.ts'])).failures).toEqual([]);
  });

  it('a .purpose dirty before and deleted by the run: a true claim does not fail', () => {
    commit('base');
    write('src/.purpose', 'name: dirty\n');
    baseline(head(), ['src/.purpose']);
    fs.writeFileSync(state(`${SID}.started.${AID}`), `first ${Math.floor(Date.now() / 1000) - 5}\n`);
    fs.rmSync(path.join(root, 'src/.purpose'));
    expect(claim('removed src/.purpose', brief(['src/a.ts'], 'purpose')).failures).toEqual([]);
  });

  it('a test file dirty before, which the baseline does not list, and never changed by the run: the false claim is not held', () => {
    write('tests/a.test.ts', 'it\n');
    commit('base');
    write('tests/a.test.ts', 'it.skip\n');
    baseline(head()); // the hook lists source and .purpose files only
    expect(claim('changed tests/a.test.ts', brief(['tests/a.test.ts'])).claims.held).toBe(0);
  });
});

describe('extra-files: a truthful list is not failed', () => {
  const many = Array.from({ length: 20 }, (_, i) => `src/mod/file-${i}.ts`);
  it('twenty files changed and all twenty named', () => {
    many.forEach((f) => write(f, 'export {};\n'));
    wrote(['src/a.ts', ...many]);
    expect(claim(`changed src/a.ts and ${many.join(' ')}`, brief(['src/a.ts'])).failures).toEqual([]);
  });
  it('the line was cut before its last file', () => {
    wrote(['src/a.ts', 'src/b.ts']);
    expect(claim('changed src/a.ts and src/', brief(['src/a.ts']), true).failures).toEqual([]);
  });
  it.each(['[id]/page.ts', 'src/[id]/page.ts'])('the other file is %s, and it is named', (f) => {
    write(f, 'export {};\n');
    wrote(['src/a.ts', f]);
    expect(claim(`changed src/a.ts, also ${f}`, brief(['src/a.ts'])).failures).toEqual([]);
  });
});

describe('keep-out wording', () => {
  it.each([
    ['bold heading', '**Do not touch:**\n- src/x.ts\n- src/y.ts\n\nEdit src/w.ts', ['src/w.ts']],
    ['typographic apostrophe', 'Don\u2019t touch src/x.ts. Edit src/w.ts', ['src/w.ts']],
    ['path before the phrase', 'Another agent is editing src/x.ts: do not touch it. Edit src/w.ts', ['src/w.ts']],
    ['comma and', 'Do not touch src/x.ts, and edit src/w.ts', ['src/w.ts']],
    ['leave alone and', 'Leave src/x.ts alone and fix src/w.ts', ['src/w.ts']],
    ['numbered', 'Keep out of these files:\n1. src/x.ts\n2) src/y.ts\nThen edit src/w.ts', ['src/w.ts']],
    ['CRLF', 'Stay out of:\r\n- src/x.ts\r\n\r\nEdit src/w.ts', ['src/w.ts']],
  ])('%s', (_n, prompt, want) => {
    expect(candidateTokens(prompt).filter((t) => t.includes('/')).map((t) => t.replace(/[.,:]+$/, ''))).toEqual(want);
  });
});

// ── Sequences through ingestReceipt ──
const TYPE = 'paradigm:builder';
function ingest(text: string | null, agentId: string, o: Partial<IngestInput> = {}): IngestResult {
  return ingestReceipt(root, { event: 'subagent-stop', sessionId: SID, agentId, agentType: TYPE, model: 'claude-haiku-4-5', stopHookActive: false, text, toolCalls: 3, ...o });
}
const failed = (): string[] => readFailedClaims(claimsFailedFile(root, SID));
const blockers = (): string => { try { return fs.readFileSync(sessionFileByLegacyName(root, `${SID}.blockers`), 'utf8'); } catch { return ''; } };
const funnel = (): unknown[] => readLearningRows<Record<string, unknown>>('team-funnel', root);
const FALSE_A = 'RECEIPT --\nitem c1 done src/gone.ts\nEND';
const clean = (f: string): string => `RECEIPT --\nitem c1 done ${f}\nEND`;

describe('two agents interleaved', () => {
  it('A fails, B (same type, other file) is clean, A resumes clean: only the last clears A', () => {
    commit('base');
    wrote(['src/a.ts'], 'ag-a'); wrote(['src/b.ts'], 'ag-b');
    expect(ingest(FALSE_A, 'ag-a').reason).toBe('claim-failed');
    expect(ingest(clean('src/b.ts'), 'ag-b').credited).toBe(true);
    expect(failed()).toHaveLength(1);
    fs.rmSync(state(`${SID}.ag-a.receipt`)); // what SubagentStart does on a resume
    expect(ingest(clean('src/a.ts'), 'ag-a').credited).toBe(true);
    expect(failed()).toEqual([]);
  });

  it('blocked, resumed with no work, resumed with work: the blocker stays until work is done', () => {
    commit('base');
    wrote(['src/a.ts'], 'ag-a');
    ingest('RECEIPT --\nblocker tool-missing vitest not here\nEND', 'ag-a');
    fs.rmSync(state(`${SID}.ag-a.receipt`));
    expect(ingest(clean('src/a.ts'), 'ag-a', { toolCalls: 0 }).reason).toBe('no-work');
    expect(blockers()).toContain('tool-missing');
    fs.rmSync(state(`${SID}.ag-a.receipt`));
    expect(ingest(clean('src/a.ts'), 'ag-a').credited).toBe(true);
    expect(blockers()).toBe('');
  });

  it('tool-missing is never cleared across types, and wrong-agent only with a shared file', () => {
    commit('base');
    wrote(['src/a.ts'], 'ag-a'); wrote(['src/a.ts'], 'ag-t'); wrote(['src/b.ts'], 'ag-u');
    ingest('RECEIPT --\nblocker tool-missing vitest no\nblocker wrong-agent src/a.ts no\nEND', 'ag-a');
    ingest(clean('src/b.ts'), 'ag-u', { agentType: 'paradigm:tester' });
    expect(blockers()).toContain('wrong-agent');
    ingest(clean('src/a.ts'), 'ag-t', { agentType: 'paradigm:tester' });
    expect(blockers()).toContain('tool-missing');
    expect(blockers()).not.toContain('wrong-agent');
  });

  it('a corrupt or empty receipt state file is no receipt: the return is judged', () => {
    commit('base');
    for (const [i, bad] of ['', '\u0000\u0001 garbage'].entries()) {
      fs.writeFileSync(state(`${SID}.ag-c${i}.receipt`), bad);
      expect(ingest(clean('src/a.ts'), `ag-c${i}`).skipped, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('a background agent', () => {
  it('hand-back, stop, stop again, then a resumed leg: one row per leg', () => {
    commit('base');
    const mark = (): void => fs.writeFileSync(state(`${SID}.ag-bg.async`), '');
    mark();
    ingest(clean('src/a.ts'), 'ag-bg', { event: 'handback' });
    expect(funnel()).toHaveLength(0);
    ingest('bye', 'ag-bg'); ingest('bye', 'ag-bg');
    expect(funnel()).toHaveLength(1);
    fs.rmSync(state(`${SID}.ag-bg.receipt`)); mark();
    ingest(FALSE_A, 'ag-bg', { event: 'handback' }); ingest('bye', 'ag-bg');
    expect(funnel()).toHaveLength(1);
  });
});
