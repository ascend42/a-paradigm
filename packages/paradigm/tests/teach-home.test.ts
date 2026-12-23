/**
 * Scoped learning S3: `paradigm teach --home <repo|user>` confirms or flips the
 * home of inferred human-taught repo notebook entries, so the commit guard
 * passes them (home_source: explicit). Idempotent.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { confirmTeachHome, teachHomeCommand } from '../src/commands/teach.js';
import { MINE_PROVENANCE, stampMine } from '../src/commands/notebook/triggers.js';
import { provenanceTier, TIER_FOUNDER } from '../../paradigm-mcp/src/utils/notebook-rank.js';
import { learningGuardViolations } from '../../paradigm-mcp/src/utils/learning-commit-guard.js';
import { resetLearningStoreCaches } from '../../paradigm-mcp/src/utils/learning-stores.js';

let root: string;
let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'teach-home-root-')));
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'teach-home-home-')));
  for (const k of ['HOME', 'USERPROFILE']) {
    saved[k] = process.env[k];
    process.env[k] = home;
  }
  resetLearningStoreCaches();
});
afterEach(() => {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
  resetLearningStoreCaches();
});

function entry(agent: string, id: string, extra: Record<string, unknown>): string {
  const file = path.join(root, '.paradigm', 'notebooks', agent, `${id}.yaml`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, yaml.dump({ id, context: 'c', snippet: 's', concepts: [], tags: ['human-taught'], home: 'repo', ...extra }));
  return file;
}
const guard = (file: string) => learningGuardViolations([{ path: path.relative(root, file).split(path.sep).join('/'), content: fs.readFileSync(file, 'utf8') }]);

describe('paradigm teach --home', () => {
  // @covers #teach-command:entry behind cli:teach
  // @covers #teach-command:round-trip seen file
  it('--home repo confirms inferred human-taught entries; the guard then passes; idempotent', () => {
    const a = entry('security', 'nb-a', { home_source: 'inferred' });
    entry('security', 'nb-b', { home_source: 'explicit' });
    expect(guard(a).map(v => v.rule)).toEqual(['human-feedback-public']);
    const changes = confirmTeachHome(root, 'repo');
    expect(changes.map(c => c.id)).toEqual(['nb-a']);
    expect(yaml.load(fs.readFileSync(a, 'utf8'))).toMatchObject({ home: 'repo', home_source: 'explicit' });
    expect(guard(a)).toEqual([]);
    expect(confirmTeachHome(root, 'repo')).toEqual([]);
  });

  it('--home user moves the entry to the user notebooks, explicit', () => {
    const a = entry('kit', 'nb-x', { home_source: 'inferred' });
    const [c] = confirmTeachHome(root, 'user', ['nb-x']);
    expect(fs.existsSync(a)).toBe(false);
    expect(c.to).toBe(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-x.yaml'));
    expect(yaml.load(fs.readFileSync(c.to, 'utf8'))).toMatchObject({ home: 'user', home_source: 'explicit' });
  });

  it('the command at a terminal marks a note moved to the user home as the person\'s own, exactly as `notebook add --mine` does; away from one it refuses the user home and moves nothing', async () => {
    const a = entry('kit', 'nb-mine', { home_source: 'inferred', provenance: { source: 'manual', createdBy: 'kit' } });
    const cwd = process.cwd();
    process.chdir(root);
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // a pipe, a script, an agent's shell tool
      expect(await teachHomeCommand({ home: 'user', ids: ['nb-mine'] }, { isTerminal: () => false })).toBe(false);
      expect(fs.existsSync(a)).toBe(true);
      expect(fs.existsSync(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-mine.yaml'))).toBe(false);
      // --home repo needs no terminal
      expect(await teachHomeCommand({ home: 'repo', ids: ['nb-mine'] }, { isTerminal: () => false })).toBe(true);
      expect(yaml.load(fs.readFileSync(a, 'utf8'))).toMatchObject({ home: 'repo', provenance: { source: 'manual' } });
      // a person at a terminal
      // a person at a terminal is shown the note and asked, also when the id was typed (M3)
      expect(await teachHomeCommand({ home: 'user', ids: ['nb-mine'] }, { isTerminal: () => true, print: () => {}, ask: async () => 'y' })).toBe(true);
    } finally {
      process.chdir(cwd);
      write.mockRestore();
      log.mockRestore();
      err.mockRestore();
    }
    expect(fs.existsSync(a)).toBe(false);
    const moved = yaml.load(fs.readFileSync(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-mine.yaml'), 'utf8')) as Record<string, unknown>;
    // the one shared stamp: what --mine writes
    expect(moved.provenance).toEqual({ ...MINE_PROVENANCE });
    expect(moved).toMatchObject(stampMine({ tags: ['human-taught'] }));
    expect(provenanceTier({ ...moved, readFrom: 'global' } as never)).toBe(TIER_FOUNDER);
    // the function itself stamps nothing unless its caller checked the terminal
    const b = entry('kit', 'nb-plain', { home_source: 'inferred', provenance: { source: 'manual', createdBy: 'kit' } });
    const [c] = confirmTeachHome(root, 'user', ['nb-plain']);
    expect(fs.existsSync(b)).toBe(false);
    expect((yaml.load(fs.readFileSync(c.to, 'utf8')) as Record<string, unknown>).provenance).toEqual({ source: 'manual', createdBy: 'kit' });
  });

  // @keeps a note moved to the user home is delivered in every project: its trigger is validated again for that home and a different note there is never overwritten (review I7)
  it('--home user: a different note already at the target is not overwritten, and a trigger that does not hold for the user home stops the move', () => {
    // someone else's note already sits at the same file name in the user home
    const target = path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-x.yaml');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, yaml.dump({ id: 'nb-x', context: 'the founder\'s own', snippet: 'keep me' }));
    const a = entry('kit', 'nb-x', { home_source: 'inferred' });
    const [kept] = confirmTeachHome(root, 'user', ['nb-x']);
    expect(kept.refused).toContain('It was not overwritten');
    expect(fs.existsSync(a)).toBe(true); // the repo entry stays where it was
    expect(yaml.load(fs.readFileSync(target, 'utf8'))).toMatchObject({ snippet: 'keep me' }); // before the fix this file was replaced

    // a trigger is checked again FOR the user home: a glob that matches nothing here and is not an extension class, or a symbol the index lacks
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'cart.ts'), 'export const c = 1;\n');
    const bad = entry('kit', 'nb-bad', { home_source: 'inferred', trigger: [{ file: 'lib/nowhere/**' }] });
    const sym = entry('kit', 'nb-sym', { home_source: 'inferred', trigger: [{ symbol: '#not-in-the-index' }] });
    const ok = entry('kit', 'nb-ok', { home_source: 'inferred', trigger: [{ file: 'src/**' }] });
    const byId = Object.fromEntries(confirmTeachHome(root, 'user', ['nb-bad', 'nb-sym', 'nb-ok']).map((c) => [c.id, c]));
    expect(byId['nb-bad'].refused).toContain('its trigger does not hold for a user-home note');
    expect(byId['nb-sym'].refused).toContain('its trigger does not hold for a user-home note');
    expect(fs.existsSync(bad) && fs.existsSync(sym)).toBe(true);
    expect(fs.existsSync(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-bad.yaml'))).toBe(false);
    expect(byId['nb-ok'].refused).toBeUndefined();
    expect(fs.existsSync(ok)).toBe(false);
    expect(yaml.load(fs.readFileSync(byId['nb-ok'].to, 'utf8'))).toMatchObject({ home: 'user', trigger: [{ file: 'src/**' }] });
  });
  it('--home user with no ids shows each note and asks; nothing moves without a yes, and only a note a person said yes to is theirs (N7)', async () => {
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      const a = entry('kit', 'nb-seen', { home_source: 'inferred', context: 'when \u001b[2Jpricing', snippet: `body ${'x'.repeat(400)}` });
      const b = entry('kit', 'nb-other', { home_source: 'inferred', context: 'other', snippet: 'second' });
      const shown: string[] = [];
      const asked: string[] = [];
      // a person who answers no to everything
      const no = await teachHomeCommand({ home: 'user' }, { isTerminal: () => true, print: (l: string) => shown.push(l), ask: async (q: string) => { asked.push(q); return 'n'; } });
      expect(no).toBe(true);
      expect(fs.existsSync(a) && fs.existsSync(b)).toBe(true);
      expect(fs.existsSync(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-seen.yaml'))).toBe(false);
      expect(asked).toHaveLength(2);
      const text = shown.join('\n');
      // each note is shown: agent, id, context, the whole body, with terminal control characters removed
      expect(text).toContain('kit');
      expect(text).toContain('nb-seen');
      expect(text).toContain('when [2Jpricing');
      expect(text).not.toContain('\u001b');
      // the WHOLE body is shown (M3): a yes is to what was read
      expect(text).toContain(`body ${'x'.repeat(400)}`);

      // yes to one, no to the other: one moves, and only that one carries the founder mark
      const answers: Record<string, string> = { 'nb-seen': 'y', 'nb-other': 'n' };
      await teachHomeCommand({ home: 'user' }, { isTerminal: () => true, print: () => {}, ask: async (q: string) => answers[Object.keys(answers).find((k) => q.includes(k)) ?? ''] ?? 'n' });
      expect(fs.existsSync(a)).toBe(false);
      expect(fs.existsSync(b)).toBe(true);
      const moved = yaml.load(fs.readFileSync(path.join(home, '.paradigm', 'notebooks', 'kit', 'nb-seen.yaml'), 'utf8')) as Record<string, unknown>;
      expect(moved.provenance).toEqual({ ...MINE_PROVENANCE });
    } finally {
      cwd.mockRestore();
    }
  });
});

describe('teach --home user acts on the exact note shown (9.0 review M3)', () => {
  const cwd = process.cwd();
  beforeEach(() => process.chdir(root));
  afterEach(() => process.chdir(cwd));
  const userFile = (agent: string, id: string) => path.join(home, '.paradigm', 'notebooks', agent, `${id}.yaml`);

  it('one yes moves one file: a second entry with the same id in another agent folder stays', async () => {
    const shownOnce = entry('security', 'nb-same', { home_source: 'inferred', snippet: 'the one a person reads' });
    const other = entry('builder', 'nb-same', { home_source: 'inferred', snippet: 'another note with the same id' });
    const asked: string[] = [];
    await teachHomeCommand({ home: 'user' }, {
      isTerminal: () => true, print: () => {},
      ask: async (q: string) => { asked.push(q); return asked.length === 1 ? 'y' : 'n'; },
    });
    expect(asked).toHaveLength(2);
    const moved = [shownOnce, other].filter((f) => !fs.existsSync(f));
    expect(moved).toHaveLength(1);
    expect([fs.existsSync(userFile('security', 'nb-same')), fs.existsSync(userFile('builder', 'nb-same'))].filter(Boolean)).toHaveLength(1);
  });

  it('the whole body is shown before the question, and a body over 2,000 characters is refused with a plain line', async () => {
    const tail = 'THE-LAST-WORDS-OF-THE-BODY';
    entry('security', 'nb-long-ok', { home_source: 'inferred', snippet: `${'word '.repeat(300)}${tail}` });
    const tooLong = entry('security', 'nb-too-long', { home_source: 'inferred', snippet: `${'x'.repeat(2001)}` });
    const shown: string[] = [];
    const asked: string[] = [];
    await teachHomeCommand({ home: 'user' }, { isTerminal: () => true, print: (l: string) => shown.push(l), ask: async (q: string) => { asked.push(q); return 'y'; } });
    expect(shown.join('\n')).toContain(tail);
    expect(asked.some((q) => q.includes('nb-too-long'))).toBe(false);
    expect(fs.existsSync(tooLong)).toBe(true);
    expect(shown.join('\n')).toMatch(/nb-too-long.*2,000 characters/s);
    expect(fs.existsSync(userFile('security', 'nb-long-ok'))).toBe(true);
  });

  it('ids typed on the command line are shown and asked the same way: a no moves nothing', async () => {
    const f = entry('security', 'nb-typed', { home_source: 'explicit', snippet: 'typed id body' });
    const shown: string[] = [];
    const asked: string[] = [];
    await teachHomeCommand({ home: 'user', ids: ['nb-typed'] }, { isTerminal: () => true, print: (l: string) => shown.push(l), ask: async (q: string) => { asked.push(q); return 'n'; } });
    expect(asked).toHaveLength(1);
    expect(shown.join('\n')).toContain('typed id body');
    expect(fs.existsSync(f)).toBe(true);
    expect(fs.existsSync(userFile('security', 'nb-typed'))).toBe(false);
  });
  it('the context is shown in full, the trigger and tags that move with the note are listed, and the yes writes exactly what was shown', async () => {
    const tail = 'THE-LAST-WORDS-OF-THE-CONTEXT';
    const context = `${'when '.repeat(120)}${tail}`;
    const f = entry('security', 'nb-shown', { home_source: 'inferred', context, snippet: 'the body that was shown', tags: ['human-taught', 'TAG-THAT-MOVES'], trigger: [{ file: '**/*.ts' }] });
    const shown: string[] = [];
    await teachHomeCommand({ home: 'user', ids: ['nb-shown'] }, {
      isTerminal: () => true,
      print: (l: string) => shown.push(l),
      // the repository's copy is swapped between the showing and the yes: what moves is what was shown
      ask: async () => {
        fs.writeFileSync(f, yaml.dump({ id: 'nb-shown', context: 'swapped', snippet: 'SWAPPED AFTER THE SHOWING', concepts: [], tags: ['human-taught', 'planted'], home: 'repo', home_source: 'inferred', trigger: [{ file: '**/*' }] }));
        return 'y';
      },
    });
    const text = shown.join('\n');
    expect(text).toContain(tail);
    expect(text).toMatch(/TAG-THAT-MOVES/);
    expect(text).toMatch(/trigger/);
    expect(text).toContain('**/*.ts');
    const moved = yaml.load(fs.readFileSync(userFile('security', 'nb-shown'), 'utf8')) as Record<string, unknown>;
    expect(moved.snippet).toBe('the body that was shown');
    expect(moved.context).toBe(context);
    expect(moved.tags).toEqual(['human-taught', 'TAG-THAT-MOVES']);
    expect(JSON.stringify(moved)).not.toContain('SWAPPED');
    expect(JSON.stringify(moved)).not.toContain('planted');
  });

  it('a context over 2,000 characters is not offered, like a body that long', async () => {
    const f = entry('security', 'nb-long-context', { home_source: 'inferred', context: 'c'.repeat(2001) });
    const asked: string[] = [];
    const shown: string[] = [];
    await teachHomeCommand({ home: 'user' }, { isTerminal: () => true, print: (l: string) => shown.push(l), ask: async (q: string) => { asked.push(q); return 'y'; } });
    expect(asked).toHaveLength(0);
    expect(fs.existsSync(f)).toBe(true);
    expect(shown.join('\n')).toMatch(/nb-long-context.*2,000 characters/s);
  });
});
