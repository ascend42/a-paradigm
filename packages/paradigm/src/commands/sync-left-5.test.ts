// @keeps `paradigm sync` leaves a linked instruction file, says which and why, and does not fail; AGENTS.md linked to another instruction file Paradigm manages is satisfied by it
/**
 * Fifth security check, C. A bare `paradigm sync` exited 1 when AGENTS.md was
 * a symbolic link: the adapter left it (it never writes through a link), and
 * the command counted a left target as a failed one. Every link target here
 * is a temp folder or a file in the temp project.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { syncCommand } from './sync.js';
import { createTempProject } from '../test-utils.js';
import type { SyncPlan } from '../core/ide-adapters/index.js';

let cleanup: (() => void) | undefined;
const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };
let fakeHome = '';
let printed: string[] = [];
beforeEach(() => {
  fakeHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-left-home-')));
  process.env.HOME = fakeHome;
  process.env.USERPROFILE = fakeHome;
  process.env.PARADIGM_LEARNING_HOME = path.join(fakeHome, 'learning');
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { printed.push(a.join(' ')); });
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(realHome)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(fakeHome, { recursive: true, force: true });
});

function project(): string {
  const { rootDir, cleanup: c } = createTempProject();
  cleanup = c;
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  return rootDir;
}

describe('a linked target is left, not failed', () => {
  it('bare sync: AGENTS.md linked to a file outside the project is left, named with the reason, and the run does not fail', async () => {
    const root = project();
    const victim = path.join(fakeHome, 'victim.md');
    fs.writeFileSync(victim, 'mine\n');
    fs.symlinkSync(victim, path.join(root, 'AGENTS.md'));
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Mine\n');
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
    const plan: SyncPlan = { dryRun: false, changed: [] };
    await syncCommand(undefined, { mcp: false, plan });
    expect(exit).not.toHaveBeenCalled();
    expect(fs.readFileSync(victim, 'utf8')).toBe('mine\n');
    expect(fs.lstatSync(path.join(root, 'AGENTS.md')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toContain('<!-- paradigm:begin');
    // the words `paradigm migrate` uses: `left N (a symbolic link)` and one `<path>: left (<reason>)` line each
    expect(plan.refused).toEqual(['AGENTS.md: left (AGENTS.md is a symbolic link)']);
    const text = printed.join('\n');
    expect(text).toContain('left 1 (a symbolic link)');
    expect(text).toContain('AGENTS.md: left (AGENTS.md is a symbolic link)');
  });

  it('quiet (as migrate and the hooks call it): resolves, nothing thrown', async () => {
    const root = project();
    fs.symlinkSync(path.join(fakeHome, 'nowhere.md'), path.join(root, 'AGENTS.md'));
    await expect(syncCommand(undefined, { mcp: false, quiet: true })).resolves.toBeUndefined();
  });

  it('a single-target sync of the linked file is left too, exit 0', async () => {
    const root = project();
    const victim = path.join(fakeHome, 'victim.md');
    fs.writeFileSync(victim, 'mine\n');
    fs.symlinkSync(victim, path.join(root, 'AGENTS.md'));
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`); }) as never);
    await syncCommand('agents', { mcp: false });
    expect(exit).not.toHaveBeenCalled();
    expect(fs.readFileSync(victim, 'utf8')).toBe('mine\n');
    expect(printed.join('\n')).toContain('AGENTS.md: left (AGENTS.md is a symbolic link)');
  });

  it('a real failure (broken markers) still fails, beside a left link', async () => {
    const root = project();
    fs.symlinkSync(path.join(fakeHome, 'nowhere.md'), path.join(root, 'AGENTS.md'));
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '<!-- paradigm:end -->\n');
    await expect(syncCommand(undefined, { mcp: false, quiet: true })).rejects.toThrow(/Left CLAUDE\.md unchanged/);
  });
});

describe('AGENTS.md linked to another root instruction file Paradigm manages', () => {
  it('a relative one-hop link AGENTS.md -> CLAUDE.md is satisfied by CLAUDE.md: not left, not written through', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Mine\n');
    fs.symlinkSync('CLAUDE.md', path.join(root, 'AGENTS.md'));
    const plan: SyncPlan = { dryRun: false, changed: [] };
    await syncCommand(undefined, { mcp: false, plan });
    expect(plan.refused ?? []).toEqual([]);
    expect(printed.join('\n')).toContain('AGENTS.md: satisfied by CLAUDE.md');
    expect(fs.lstatSync(path.join(root, 'AGENTS.md')).isSymbolicLink()).toBe(true);
    const claude = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    // one managed region, CLAUDE.md's own: the agents text was not merged in through the link
    expect(claude.match(/<!-- paradigm:begin/g)?.length).toBe(1);
  });

  it('not satisfied: an absolute link, a link to a file Paradigm does not manage, a link out of the root, two hops', async () => {
    for (const make of [
      (root: string) => fs.symlinkSync(path.join(root, 'CLAUDE.md'), path.join(root, 'AGENTS.md')),
      (root: string) => { fs.writeFileSync(path.join(root, 'NOTES.md'), 'n\n'); fs.symlinkSync('NOTES.md', path.join(root, 'AGENTS.md')); },
      (root: string) => fs.symlinkSync('../CLAUDE.md', path.join(root, 'AGENTS.md')),
      (root: string) => { fs.rmSync(path.join(root, 'CLAUDE.md')); fs.writeFileSync(path.join(root, 'REAL.md'), 'r\n'); fs.symlinkSync('REAL.md', path.join(root, 'CLAUDE.md')); fs.symlinkSync('CLAUDE.md', path.join(root, 'AGENTS.md')); },
    ]) {
      cleanup?.();
      const root = project();
      fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Mine\n');
      make(root);
      const plan: SyncPlan = { dryRun: false, changed: [] };
      await syncCommand(undefined, { mcp: false, quiet: true, plan });
      expect(plan.refused).toContain('AGENTS.md: left (AGENTS.md is a symbolic link)');
    }
  });
});
