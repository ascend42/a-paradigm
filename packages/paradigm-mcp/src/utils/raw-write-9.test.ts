// @keeps a writer the MCP server or a hook reaches never writes or deletes through a symbolic link a repository ships, and a repository's config never moves a machine-kept log
/**
 * The third 9.0 security review (H1 unit half, H3, H4, M1, and the new
 * safe-write primitives). Real symbolic links; every link target is a temp
 * folder made here. HOME and PARADIGM_LEARNING_HOME are the sandbox the
 * package's vitest.setup.ts made.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import { homeOf } from './learning-stores.js';
import { recordLoreEntry, rebuildTimeline, addLoreReview, type LoreEntry } from './lore-loader.js';
import { migrateLegacyEntries } from './lore-legacy.js';
import * as safe from './safe-write.js';
import { handleHabitsTool } from '../tools/habits.js';

const WIN = process.platform === 'win32';
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}
const put = (root: string, rel: string, content: string): void => {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};
/** Every file below `dir` with its bytes, so "byte-identical" is one comparison. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, pre: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else out[rel] = fs.readFileSync(path.join(d, e.name)).toString('base64');
    }
  };
  walk(dir, '');
  return out;
}
function project(): string {
  const root = temp('rw9-root-');
  put(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: rw9\n');
  return root;
}
function victim(): string {
  const v = temp('rw9-victim-');
  put(v, 'keep.txt', 'the person\'s own file\n');
  return v;
}
const entry = (over: Partial<LoreEntry> = {}): LoreEntry => ({
  id: '', type: 'agent-session', timestamp: '2026-12-23T10:00:00.000Z', author: 'tester',
  title: 'a title', summary: 'a summary', symbols_touched: [], ...over,
} as LoreEntry);

describe('H1: a machine-kept log is not moved by the repository\'s config', () => {
  it('learning.default_home in a repository config does not change the home of a machine-default artifact', () => {
    for (const a of ['hook-timings', 'team-funnel', 'agent-runs', 'note-deliveries', 'compliance-history', 'settlement-liveness', 'postflight-liveness', 'note-stats'] as const) {
      expect(homeOf(a, null, { learning: { default_home: { [a]: 'repo' } } }), a).toBe('machine');
      expect(homeOf(a, null, { learning: { default_home: { [a]: 'user' } } }), a).toBe('machine');
      // a row read from a repository file that names its own home does not move one either
      expect(homeOf(a, { home: 'repo' }, null), a).toBe('machine');
    }
    // an artifact that is not machine-kept still follows the repository's config
    expect(homeOf('note-use', null, { learning: { default_home: { 'note-use': 'repo' } } })).toBe('repo');
  });
});

describe.skipIf(WIN)('H3: the MCP lore writer goes through no link', () => {
  it('a linked entries/<date> folder: recording refuses, the folder it points at is byte-identical', async () => {
    const root = project();
    const v = victim();
    fs.mkdirSync(path.join(root, '.paradigm', 'lore', 'entries'), { recursive: true });
    fs.symlinkSync(v, path.join(root, '.paradigm', 'lore', 'entries', '2026-12-23'));
    const before = snapshot(v);
    await expect(recordLoreEntry(root, entry(), { home: 'repo' })).rejects.toThrow();
    expect(snapshot(v)).toEqual(before);
  });

  it('a linked timeline.yaml: the file it points at is byte-identical after a rebuild', async () => {
    const root = project();
    const v = victim();
    put(root, '.paradigm/lore/entries/2026-12-22/L-2026-12-22-tester-001.lore', yaml.dump(entry({ id: 'L-2026-12-22-tester-001', timestamp: '2026-12-22T10:00:00.000Z' })));
    fs.symlinkSync(path.join(v, 'keep.txt'), path.join(root, '.paradigm', 'lore', 'timeline.yaml'));
    const before = snapshot(v);
    await rebuildTimeline(root).catch(() => undefined);
    expect(snapshot(v)).toEqual(before);
  });

  it('a linked entry file: a review is not written through it', async () => {
    const root = project();
    const v = victim();
    put(v, 'entry.lore', yaml.dump(entry({ id: 'L-2026-12-22-tester-001', timestamp: '2026-12-22T10:00:00.000Z' })));
    fs.mkdirSync(path.join(root, '.paradigm', 'lore', 'entries', '2026-12-22'), { recursive: true });
    fs.symlinkSync(path.join(v, 'entry.lore'), path.join(root, '.paradigm', 'lore', 'entries', '2026-12-22', 'L-2026-12-22-tester-001.lore'));
    const before = snapshot(v);
    await addLoreReview(root, 'L-2026-12-22-tester-001', { reviewer: 'r', verdict: 'approved' } as never).catch(() => false);
    expect(snapshot(v)).toEqual(before);
  });

  it('a multi-line project value in config becomes one printable line of at most 120 characters in timeline.yaml', async () => {
    const root = temp('rw9-root-');
    put(root, '.paradigm/config.yaml', `version: "2.0"\nproject: "rw9\\nentries: 99999\\nauthors: [evil]\\n\\u001b[2Jhidden ${'x'.repeat(300)}"\n`);
    await recordLoreEntry(root, entry(), { home: 'repo' });
    const text = fs.readFileSync(path.join(root, '.paradigm', 'lore', 'timeline.yaml'), 'utf8');
    const parsed = yaml.load(text) as { project: string; entries: number };
    expect(parsed.entries).toBe(1);
    expect(parsed.project).not.toMatch(/[\n\r\u001b]/);
    expect(parsed.project.length).toBeLessThanOrEqual(120);
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/\u001b/);
  });
});

describe.skipIf(WIN)('H4: the .habits-blocking marker is not written through a link', () => {
  it('habits check on-stop with a blocking violation: a linked marker\'s target is byte-identical, a dangling one creates nothing', async () => {
    const habit = 'version: "1.0"\nhabits:\n  - id: rw9-must-call\n    name: Must call\n    description: a habit that cannot be met here\n    category: verification\n    trigger: on-stop\n    severity: block\n    enabled: true\n    check:\n      type: tool-called\n      params:\n        tools: [paradigm_tool_nobody_called]\n';
    for (const dangling of [false, true]) {
      const root = project();
      const v = victim();
      put(root, '.paradigm/habits.yaml', habit);
      const target = dangling ? path.join(v, 'made-by-the-hook.txt') : path.join(v, 'keep.txt');
      fs.symlinkSync(target, path.join(root, '.paradigm', '.habits-blocking'));
      const before = snapshot(v);
      const out = await handleHabitsTool('paradigm_habits_check', { trigger: 'on-stop', record: false, filesModified: ['src/a.ts'] }, { rootDir: root } as never);
      expect(JSON.stringify(out)).toContain('rw9-must-call');
      expect(snapshot(v), dangling ? 'dangling' : 'existing').toEqual(before);
    }
  });
});

describe.skipIf(WIN)('M1: the legacy lore migration', () => {
  const legacy = (date: string): string => `title: old entry\nsummary: from before\ndate: ${JSON.stringify(date)}\ntype: human-note\n`;
  it('an entry whose date is not YYYY-MM-DD is left where it is and nothing is written elsewhere', () => {
    const root = project();
    put(root, '.paradigm/lore/entries/old.yaml', legacy('../../../x'));
    const before = snapshot(root);
    expect(migrateLegacyEntries(root, () => 'tester')).toBe(0);
    expect(snapshot(root)).toEqual(before);
  });
  it('a linked date folder: the entry is left, the folder the link points at is byte-identical', () => {
    const root = project();
    const v = victim();
    put(root, '.paradigm/lore/entries/old.yaml', legacy('2026-02-21'));
    fs.symlinkSync(v, path.join(root, '.paradigm', 'lore', 'entries', '2026-02-21'));
    const before = snapshot(v);
    expect(migrateLegacyEntries(root, () => 'tester')).toBe(0);
    expect(snapshot(v)).toEqual(before);
    expect(fs.existsSync(path.join(root, '.paradigm', 'lore', 'entries', 'old.yaml'))).toBe(true);
  });
});

describe.skipIf(WIN)('safe-write: rename, remove a folder, copy', () => {
  const s = safe as unknown as {
    safeRename: (from: string, to: string, opts?: { root?: string }) => void;
    safeRemoveDir: (dir: string, opts?: { root?: string; emptyOnly?: boolean }) => boolean;
    safeCopyFile: (from: string, to: string, opts?: { root?: string }) => string;
    safeMkdirAt: (dir: string, opts?: { root?: string; mode?: number }) => string;
  };
  it('safeRemoveDir removes a folder, unlinks a link inside it without following, and refuses a linked folder or one outside the root', () => {
    const root = project();
    const v = victim();
    put(root, '.paradigm/cache/a/b.txt', 'b');
    fs.symlinkSync(v, path.join(root, '.paradigm', 'cache', 'a', 'link'));
    expect(s.safeRemoveDir(path.join(root, '.paradigm', 'cache'), { root })).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm', 'cache'))).toBe(false);
    expect(snapshot(v)).toEqual({ 'keep.txt': Buffer.from('the person\'s own file\n').toString('base64') });
    // the folder itself is a link: refused, the target keeps its files
    fs.symlinkSync(v, path.join(root, '.paradigm', 'linked'));
    expect(s.safeRemoveDir(path.join(root, '.paradigm', 'linked'), { root })).toBe(false);
    expect(fs.existsSync(path.join(v, 'keep.txt'))).toBe(true);
    // below a linked folder: refused
    expect(s.safeRemoveDir(path.join(root, '.paradigm', 'linked', 'sub'), { root })).toBe(false);
    // outside the root: refused
    expect(s.safeRemoveDir(v, { root })).toBe(false);
    expect(s.safeRemoveDir(root, { root })).toBe(false);
    expect(fs.existsSync(path.join(v, 'keep.txt'))).toBe(true);
  });
  it('safeRename refuses a link at either end; safeCopyFile refuses a linked source or destination', () => {
    const root = project();
    const v = victim();
    put(root, '.paradigm/a.txt', 'a');
    fs.symlinkSync(path.join(v, 'keep.txt'), path.join(root, '.paradigm', 'dest-link'));
    expect(() => s.safeRename(path.join(root, '.paradigm', 'a.txt'), path.join(root, '.paradigm', 'dest-link'), { root })).toThrow(safe.UnsafePathError);
    fs.symlinkSync(path.join(v, 'keep.txt'), path.join(root, '.paradigm', 'src-link'));
    expect(() => s.safeRename(path.join(root, '.paradigm', 'src-link'), path.join(root, '.paradigm', 'b.txt'), { root })).toThrow(safe.UnsafePathError);
    expect(() => s.safeCopyFile(path.join(root, '.paradigm', 'src-link'), path.join(root, '.paradigm', 'copy.txt'), { root })).toThrow(safe.UnsafePathError);
    expect(fs.existsSync(path.join(root, '.paradigm', 'copy.txt'))).toBe(false);
    expect(() => s.safeCopyFile(path.join(root, '.paradigm', 'a.txt'), path.join(root, '.paradigm', 'dest-link'), { root })).toThrow(safe.UnsafePathError);
    expect(fs.readFileSync(path.join(v, 'keep.txt'), 'utf8')).toBe('the person\'s own file\n');
    s.safeRename(path.join(root, '.paradigm', 'a.txt'), path.join(root, '.paradigm', 'b.txt'), { root });
    expect(s.safeCopyFile(path.join(root, '.paradigm', 'b.txt'), path.join(root, '.paradigm', 'sub', 'c.txt'), { root })).toContain('c.txt');
    expect(fs.readFileSync(path.join(root, '.paradigm', 'sub', 'c.txt'), 'utf8')).toBe('a');
  });
  it('safeMkdirAt refuses a link on the way and makes nothing behind it', () => {
    const root = project();
    const v = victim();
    fs.symlinkSync(v, path.join(root, '.paradigm', 'events'));
    expect(() => s.safeMkdirAt(path.join(root, '.paradigm', 'events', 'new'), { root })).toThrow(safe.UnsafePathError);
    expect(fs.existsSync(path.join(v, 'new'))).toBe(false);
  });
});

describe.skipIf(WIN)('skill projection: a linked source is never copied, a delete stays in its own folder', () => {
  it('a skill whose SKILL.md, resource folder or resource file is a link is refused before anything is read', async () => {
    const { buildProjectedTree, linkedSkillSource, sweepStaleTemps: sweepSkillTemps } = await import('./skill-projector.js');
    const priv = temp('rw9-private-');
    put(priv, 'id_rsa', 'PRIVATE KEY MATERIAL\n');
    put(priv, 'notes/secret.md', 'private notes\n');
    const mk = (): string => {
      const dir = path.join(temp('rw9-skill-'), 'my-skill');
      put(dir, 'SKILL.md', '---\nname: my-skill\ndescription: d\n---\nbody\n');
      put(dir, 'references/ok.md', 'fine\n');
      return dir;
    };
    const skill = (dir: string) => ({ name: 'my-skill', description: 'd', body: 'body', dir, scope: 'project', metadata: { paradigm: { id: 'my-skill', version: '1.0.0' } } }) as never;
    // a resource file that is a link to a private file
    const a = mk();
    fs.symlinkSync(path.join(priv, 'id_rsa'), path.join(a, 'references', 'key.md'));
    expect(linkedSkillSource(a)).toBe('references/key.md');
    expect(() => buildProjectedTree(skill(a))).toThrow(/symbolic link/);
    // a resource folder that is a link
    const b = mk();
    fs.symlinkSync(path.join(priv, 'notes'), path.join(b, 'assets'));
    expect(linkedSkillSource(b)).toBe('assets');
    expect(() => buildProjectedTree(skill(b))).toThrow(/symbolic link/);
    // SKILL.md itself
    const c = mk();
    fs.unlinkSync(path.join(c, 'SKILL.md'));
    fs.symlinkSync(path.join(priv, 'notes', 'secret.md'), path.join(c, 'SKILL.md'));
    expect(linkedSkillSource(c)).toBe('SKILL.md');
    // the skill folder itself
    const d = path.join(temp('rw9-skill-'), 'linked-skill');
    fs.symlinkSync(priv, d);
    expect(linkedSkillSource(d)).toBe('.');
    // a plain skill has none
    expect(linkedSkillSource(mk())).toBeNull();

    // the sweep of stale temp folders removes its own leftovers and never goes through a link
    const skillsRoot = temp('rw9-skills-root-');
    put(skillsRoot, '.pdg-x.tmp-1-aaaa/SKILL.md', 'left');
    fs.symlinkSync(priv, path.join(skillsRoot, '.pdg-y.old-1-bbbb'));
    const before = snapshot(priv);
    const old = Date.now() + 60 * 60 * 1000;
    const removed = sweepSkillTemps(skillsRoot, old);
    expect(removed).toEqual(['.pdg-x.tmp-1-aaaa']);
    expect(snapshot(priv)).toEqual(before);
    expect(fs.lstatSync(path.join(skillsRoot, '.pdg-y.old-1-bbbb')).isSymbolicLink()).toBe(true);
  });
});
