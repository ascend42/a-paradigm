// @covers #lore-home:round-trip seen file
/**
 * #lore-home: a lore entry is recorded in the repository or privately in the
 * user home; reads merge both and label each by where it was read; a private
 * entry's text never lands under the repository; the commit guard refuses a
 * private entry staged by hand.
 *
 * HOME and PARADIGM_LEARNING_HOME are temp folders (vitest.setup.ts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hookStateFile } from './session-state.js';
import * as yaml from 'js-yaml';
import { ARTIFACTS, LearningHomeError, pathFor, resetLearningStoreCaches } from './learning-stores.js';
import { LORE_RECORDED_MARKER, isPrivateLoreText, isRepoLorePath, loreDefaultHome, mergeLoreByHome, privateLoreDir, readLoreHome, resolveLoreHome } from './lore-home.js';
import { deleteLoreEntry, loadLoreEntries, loadLoreEntry, recordLoreEntry, updateLoreEntry, type LoreEntry } from './lore-loader.js';
import { isGuardedPath, learningGuardViolations, LEARNING_GUARD_SCHEMA, PRIVATE_LORE_DETAIL } from './learning-commit-guard.js';
import { handleLoreTool } from '../tools/lore.js';

const PLANTED = 'The checkout flow has no test at all and the refund gate is never refused: zebra-quartz-7731.';
let repo: string;
const savedLearning = process.env.PARADIGM_LEARNING_HOME;

function entry(over: Partial<LoreEntry> = {}): LoreEntry {
  return { id: '', type: 'milestone', timestamp: '2026-12-23T10:00:00.000Z', author: 'tester', title: 'A run', summary: PLANTED, symbols_touched: [], body: `Body. ${PLANTED}`, ...over };
}

/** Every file under `dir` whose bytes hold `needle`. */
function filesHolding(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && fs.readFileSync(p, 'latin1').includes(needle)) hits.push(path.relative(dir, p));
    }
  };
  walk(dir);
  return hits;
}

beforeEach(() => {
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lore-home-')));
  fs.mkdirSync(path.join(repo, '.paradigm'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\n');
  resetLearningStoreCaches();
});
afterEach(() => {
  process.env.PARADIGM_LEARNING_HOME = savedLearning;
  resetLearningStoreCaches();
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('the sandbox', () => {
  it('never resolves the real home', () => {
    expect(os.homedir()).not.toBe(process.env.PARADIGM_TEST_REAL_HOME);
    expect(privateLoreDir(repo).startsWith(String(process.env.PARADIGM_LEARNING_HOME))).toBe(true);
  });
});

describe('the home of a new entry', () => {
  it('lore is a registered artifact: repo by default, the user home per repository for private', () => {
    expect(ARTIFACTS.lore).toEqual({ defaultHome: 'repo', rel: ['lore'] });
    expect(pathFor('lore', 'repo', repo)).toBe(path.join(repo, '.paradigm', 'lore'));
    const priv = privateLoreDir(repo);
    expect(priv).toMatch(/projects[\\/][^\\/]+[\\/]lore$/);
    expect(priv.startsWith(repo)).toBe(false);
  });

  it('is what the caller asks, else config lore.default_home, else repo', () => {
    expect(loreDefaultHome(repo)).toBe('repo');
    expect(resolveLoreHome(repo, undefined)).toBe('repo');
    expect(resolveLoreHome(repo, 'private')).toBe('private');
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nproject: fixture\nlore:\n  default_home: private\n');
    expect(loreDefaultHome(repo)).toBe('private');
    expect(resolveLoreHome(repo, 'repo')).toBe('repo');
    // a value that is neither home is not a home: the default applies
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nlore:\n  default_home: everywhere\n');
    expect(loreDefaultHome(repo)).toBe('repo');
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'lore: [unclosed');
    expect(loreDefaultHome(repo)).toBe('repo');
    expect([readLoreHome('public'), readLoreHome('user'), readLoreHome('machine'), readLoreHome(1)]).toEqual(['repo', 'private', null, null]);
  });
});

describe('recording', () => {
  // @covers #lore-home:private-never-in-repo seen file
  it('a private entry is written to the user home and its text is nowhere under the repository', async () => {
    const id = await recordLoreEntry(repo, entry(), { home: 'private' });
    expect(id).toMatch(/^L-2026-12-23-tester-100000-001$/);
    const file = path.join(privateLoreDir(repo), 'entries', '2026-12-23', `${id}.lore`);
    const stored = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(stored).toMatchObject({ id, home: 'private', summary: PLANTED });
    // the planted sentence, searched for in every file of the repository tree
    expect(filesHolding(repo, 'zebra-quartz-7731')).toEqual([]);
    // nothing of lore was made in the repository at all: no entries folder, no timeline
    expect(fs.existsSync(path.join(repo, '.paradigm', 'lore'))).toBe(false);
    // ...but the Stop hook's lore check can see that an entry was recorded: the marker holds a time and nothing else
    expect(fs.readFileSync(hookStateFile(repo, LORE_RECORDED_MARKER), 'utf8')).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\n$/);
  });

  it('a repo entry is written where it always was, with no home key in its file', async () => {
    const id = await recordLoreEntry(repo, entry({ summary: 'public words' }));
    const text = fs.readFileSync(path.join(repo, '.paradigm', 'lore', 'entries', '2026-12-23', `${id}.lore`), 'utf8');
    expect(text).toContain('public words');
    expect(text).not.toMatch(/^home:/m);
    expect(fs.existsSync(privateLoreDir(repo))).toBe(false);
    // the marker is touched for a repo record too, and again on the next one
    const marker = hookStateFile(repo, LORE_RECORDED_MARKER);
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(marker, old, old);
    await recordLoreEntry(repo, entry({ summary: 'another' }));
    expect(fs.statSync(marker).mtimeMs).toBeGreaterThan(old.getTime() + 30_000);
  });

  it('config lore.default_home: private sends an entry with no home to the user home', async () => {
    fs.writeFileSync(path.join(repo, '.paradigm', 'config.yaml'), 'version: "2.0"\nlore:\n  default_home: private\n');
    await recordLoreEntry(repo, entry());
    expect(filesHolding(repo, 'zebra-quartz-7731')).toEqual([]);
    expect((await loadLoreEntries(repo)).map((e) => e.home)).toEqual(['private']);
  });

  it('refuses to write private lore when the user home resolves inside the repository', async () => {
    process.env.PARADIGM_LEARNING_HOME = path.join(repo, 'learning');
    resetLearningStoreCaches();
    await expect(recordLoreEntry(repo, entry(), { home: 'private' })).rejects.toBeInstanceOf(LearningHomeError);
    expect(filesHolding(repo, 'zebra-quartz-7731')).toEqual([]);
  });

  it('the two homes never share an id', async () => {
    const a = await recordLoreEntry(repo, entry({ summary: 'repo one' }), { home: 'repo' });
    const b = await recordLoreEntry(repo, entry(), { home: 'private' });
    const c = await recordLoreEntry(repo, entry({ summary: 'repo two' }), { home: 'repo' });
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('reading', () => {
  it('merges both homes, newest first, each entry labelled by where it was read', async () => {
    const pub = await recordLoreEntry(repo, entry({ timestamp: '2026-12-22T09:00:00.000Z', summary: 'public' }), { home: 'repo' });
    const priv = await recordLoreEntry(repo, entry({ timestamp: '2026-12-23T09:00:00.000Z' }), { home: 'private' });
    const all = await loadLoreEntries(repo);
    expect(all.map((e) => [e.id, e.home])).toEqual([[priv, 'private'], [pub, 'repo']]);
    expect((await loadLoreEntry(repo, priv))?.home).toBe('private');
    expect((await loadLoreEntries(repo, { dateFrom: '2026-12-23' })).map((e) => e.id)).toEqual([priv]);
    // the tool says which is which
    const search = JSON.parse((await handleLoreTool('paradigm_lore_search', {}, { rootDir: repo } as never)).text);
    expect(search.entries.map((e: { id: string; home: string }) => [e.id, e.home])).toEqual([[priv, 'private'], [pub, 'repo']]);
  });

  it('the place a file is in wins over what it says, and the repo entry wins on one id', () => {
    const merged = mergeLoreByHome(
      [{ id: 'L-1', timestamp: '2026-01-02', home: 'private' as const }],
      [{ id: 'L-1', timestamp: '2026-01-02', home: 'private' as const }, { id: 'L-2', timestamp: '2026-01-03', home: 'private' as const }],
    );
    expect(merged).toEqual([{ id: 'L-2', timestamp: '2026-01-03', home: 'private' }, { id: 'L-1', timestamp: '2026-01-02', home: 'repo' }]);
  });

  it('a private entry is edited and deleted where it lives, never copied into the repository', async () => {
    const id = await recordLoreEntry(repo, entry(), { home: 'private' });
    expect(await updateLoreEntry(repo, id, { title: 'A run, retitled' })).toBe(true);
    expect((await loadLoreEntry(repo, id))?.title).toBe('A run, retitled');
    expect(filesHolding(repo, 'zebra-quartz-7731')).toEqual([]);
    expect(await deleteLoreEntry(repo, id)).toBe(true);
    expect(await loadLoreEntries(repo)).toEqual([]);
  });
});

describe('paradigm_lore op record', () => {
  const ctx = (): never => ({ rootDir: repo } as never);
  const args = { title: 'A run', summary: PLANTED, symbols_touched: [], learnings: [PLANTED], files_created: ['a.ts', 'b.ts'], stream: 'work-log' };

  it('home: private records outside the repository and routes nothing into it', async () => {
    const res = JSON.parse((await handleLoreTool('paradigm_lore_record', { ...args, home: 'private' }, ctx())).text);
    expect(res).toMatchObject({ success: true, home: 'private' });
    expect(res.message).toContain('not in the repository');
    expect(res).not.toHaveProperty('stream');
    expect(filesHolding(repo, 'zebra-quartz-7731')).toEqual([]);
  });

  it('a home that is neither is refused, and nothing is recorded', async () => {
    const res = JSON.parse((await handleLoreTool('paradigm_lore_record', { ...args, home: 'pubic' }, ctx())).text);
    expect(res).toMatchObject({ success: false });
    expect(await loadLoreEntries(repo)).toEqual([]);
  });

  it('no home is the repository, as before', async () => {
    const res = JSON.parse((await handleLoreTool('paradigm_lore_record', { title: 'Public', summary: 'public words', symbols_touched: [] }, ctx())).text);
    expect(res).toMatchObject({ success: true, home: 'repo' });
    expect(filesHolding(repo, 'public words').some((f) => f.includes(path.join('lore', 'entries')))).toBe(true);
  });
});

describe('the commit guard', () => {
  const privateEntry = yaml.dump({ id: 'L-2026-12-23-tester-100000-001', home: 'private', title: 'A run', summary: PLANTED });
  const publicEntry = yaml.dump({ id: 'L-2026-12-23-tester-100000-002', title: 'A run', summary: `mentions ${os.homedir()}/x and is still an ordinary entry` });

  // @covers #lore-home:private-never-in-repo seen record
  it('refuses a lore entry marked private that was staged in the repository, and holds an ordinary entry to nothing else', () => {
    expect(LEARNING_GUARD_SCHEMA).toBe('learning-guard:v5');
    const p = '.paradigm/lore/entries/2026-12-23/L-2026-12-23-tester-100000-001.lore';
    expect(isGuardedPath(p)).toBe(true);
    expect(isRepoLorePath('packages/x/.paradigm/lore/entries/2026-12-23/a.yaml')).toBe(true);
    expect(isRepoLorePath('docs/lore/entries/a.lore')).toBe(false);
    expect(learningGuardViolations([{ path: p, content: privateEntry }])).toEqual([{ path: p, rule: 'private-lore', detail: PRIVATE_LORE_DETAIL }]);
    // a modified file is judged on what is staged now, not only on what it adds
    expect(learningGuardViolations([{ path: p, content: privateEntry, previous: publicEntry }])).toHaveLength(1);
    // an ordinary entry passes, machine paths and all: lore is otherwise out of the guard's scope
    expect(learningGuardViolations([{ path: p, content: publicEntry }], { localPaths: [os.homedir()] })).toEqual([]);
    expect(isPrivateLoreText('home: user\n')).toBe(true);
    expect(isPrivateLoreText('home: "private"\ntitle: [unclosed')).toBe(true);
    expect(isPrivateLoreText('summary: "home: private is a phrase here"\n')).toBe(false);
  });
});
