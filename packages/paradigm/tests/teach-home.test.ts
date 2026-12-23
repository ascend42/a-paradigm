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
      expect(await teachHomeCommand({ home: 'user', ids: ['nb-mine'] }, { isTerminal: () => true })).toBe(true);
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
});
