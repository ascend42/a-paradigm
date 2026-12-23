// @keeps paradigm migrate, hooks install and hooks uninstall write no instruction, config or hook file through a symbolic link: the linked target is left and named with its reason, the others are written
/**
 * Fourth security check, N2: `paradigm migrate --apply` (and the
 * `paradigm_migrate` MCP tool, and `paradigm refactor`) reach the instruction
 * file writers and the hook installer, which wrote raw. Real symbolic links
 * in temp folders; every link target is a temp folder made here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { migrateRoot } from './runner.js';
import { hooksInstallCommand, hooksUninstallCommand } from '../hooks/index.js';

let base: string;
let root: string;
let home: string;
let victim: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, PARADIGM_LEARNING_HOME: process.env.PARADIGM_LEARNING_HOME };

const w = (dir: string, rel: string, text: string): void => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { out.push(`d ${path.relative(dir, p)}`); walk(p); }
      else out.push(`f ${path.relative(dir, p)} ${st.mode.toString(8)} ${fs.readFileSync(p).toString('hex')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-links-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  victim = path.join(base, 'victim');
  for (const d of [root, home, victim]) fs.mkdirSync(d, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PARADIGM_LEARNING_HOME = path.join(home, 'learning');
  w(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\ndiscipline: auto\n');
  w(root, '.purpose', 'version: "2.0"\ncomponents:\n  thing:\n    description: a component\n    path: a.ts\n');
  w(root, 'a.ts', 'export const a = 1;\n');
  w(victim, 'notes.md', '# the victim file\n');
  w(victim, 'settings.json', '{"mine":true}\n');
  w(victim, 'pre-commit', '#!/bin/sh\necho mine\n');
  w(victim, 'dir/keep.txt', 'keep\n');
  w(victim, 'dir/copilot-instructions.md', '# mine\n');
  git(root, 'init', '-q', '-b', 'main');
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

describe('paradigm migrate --apply and linked instruction files (N2)', () => {
  it('a linked CLAUDE.md, AGENTS.md, .windsurfrules, .cursor/rules, .github and .mcp.json are left and named; nothing outside the project changes', async () => {
    fs.symlinkSync(path.join(victim, 'notes.md'), path.join(root, 'CLAUDE.md'));
    fs.symlinkSync(path.join(victim, 'made-agents.md'), path.join(root, 'AGENTS.md')); // dangling
    fs.symlinkSync(path.join(victim, 'notes.md'), path.join(root, '.windsurfrules'));
    fs.mkdirSync(path.join(root, '.cursor'));
    fs.symlinkSync(path.join(victim, 'dir'), path.join(root, '.cursor', 'rules'));
    fs.symlinkSync(path.join(victim, 'dir'), path.join(root, '.github'));
    fs.symlinkSync(path.join(victim, 'settings.json'), path.join(root, '.mcp.json'));
    fs.symlinkSync(path.join(victim, 'settings.json'), path.join(root, '.cursor', 'mcp.json'));
    const before = snapshot(victim);
    const { report } = await migrateRoot(root, { apply: true });
    expect(snapshot(victim)).toBe(before);
    const left = report.filesLeft.join('\n');
    for (const name of ['CLAUDE.md', 'AGENTS.md', '.windsurfrules', '.cursor/rules', '.github', '.mcp.json', '.cursor/mcp.json']) {
      expect(left, name).toMatch(new RegExp(`(^|\\n)${name.replace(/[.]/g, '\\.')}[^\\n]*symbolic link`));
    }
    // the run went on: the index was still rebuilt
    expect(fs.existsSync(path.join(root, '.paradigm', 'scan-index.json'))).toBe(true);
  }, 60_000);

  it('one linked target does not stop the others: CLAUDE.md linked, AGENTS.md written', async () => {
    fs.symlinkSync(path.join(victim, 'notes.md'), path.join(root, 'CLAUDE.md'));
    w(root, 'AGENTS.md', '# mine\n');
    const before = snapshot(victim);
    const { report } = await migrateRoot(root, { apply: true });
    expect(snapshot(victim)).toBe(before);
    expect(report.errors).toBe(0);
    expect(report.filesLeft.join('\n')).toMatch(/CLAUDE\.md[^\n]*symbolic link/);
    expect(fs.lstatSync(path.join(root, 'AGENTS.md')).isFile()).toBe(true);
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toContain('paradigm:begin');
    expect(report.filesChanged).toContain('AGENTS.md');
    expect(report.filesChanged).not.toContain('CLAUDE.md');
  }, 60_000);

  it('linked .git/hooks/pre-commit, .claude/hooks and .claude/settings.json are left and named by the hook step', async () => {
    fs.rmSync(path.join(root, '.git', 'hooks', 'pre-commit'), { force: true });
    fs.symlinkSync(path.join(victim, 'pre-commit'), path.join(root, '.git', 'hooks', 'pre-commit'));
    fs.mkdirSync(path.join(root, '.claude'));
    fs.symlinkSync(path.join(victim, 'dir'), path.join(root, '.claude', 'hooks'));
    fs.symlinkSync(path.join(victim, 'settings.json'), path.join(root, '.claude', 'settings.json'));
    const before = snapshot(victim);
    const { report } = await migrateRoot(root, { apply: true });
    expect(snapshot(victim)).toBe(before);
    const left = report.filesLeft.join('\n');
    expect(left).toMatch(/\.git\/hooks\/pre-commit[^\n]*symbolic link/);
    expect(left).toMatch(/\.claude\/hooks[^\n]*symbolic link/);
    expect(left).toMatch(/\.claude\/settings\.json[^\n]*symbolic link/);
    // the other git hooks were still installed
    expect(fs.lstatSync(path.join(root, '.git', 'hooks', 'post-commit')).isFile()).toBe(true);
  }, 60_000);
});

describe('paradigm hooks install and uninstall with links (N2)', () => {
  const quiet = (): void => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'cwd').mockReturnValue(root);
  };

  it('install: a git hook is written 0755 by a rename, and a linked hook file keeps the bytes and mode of what it points at', async () => {
    quiet();
    fs.chmodSync(path.join(victim, 'pre-commit'), 0o600);
    fs.symlinkSync(path.join(victim, 'pre-commit'), path.join(root, '.git', 'hooks', 'pre-push'));
    const before = snapshot(victim);
    const plan = { changed: [] as string[], refused: [] as string[] };
    await hooksInstallCommand({ git: true, upgrade: true, plan });
    expect(snapshot(victim)).toBe(before);
    expect(plan.refused.join('\n')).toMatch(/\.git\/hooks\/pre-push[^\n]*symbolic link/);
    const st = fs.lstatSync(path.join(root, '.git', 'hooks', 'pre-commit'));
    expect(st.isFile()).toBe(true);
    expect(st.mode & 0o777).toBe(0o755);
    expect(fs.readdirSync(path.join(root, '.git', 'hooks')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  }, 60_000);

  it('install --cursor: linked .cursor/hooks and .cursor/hooks.json are left', async () => {
    quiet();
    fs.mkdirSync(path.join(root, '.cursor'));
    fs.symlinkSync(path.join(victim, 'dir'), path.join(root, '.cursor', 'hooks'));
    fs.symlinkSync(path.join(victim, 'settings.json'), path.join(root, '.cursor', 'hooks.json'));
    const before = snapshot(victim);
    const plan = { changed: [] as string[], refused: [] as string[] };
    await hooksInstallCommand({ cursor: true, upgrade: true, plan });
    expect(snapshot(victim)).toBe(before);
    expect(plan.refused.join('\n')).toMatch(/\.cursor\/hooks[^\n]*symbolic link/);
    expect(plan.refused.join('\n')).toMatch(/\.cursor\/hooks\.json[^\n]*symbolic link/);
  }, 60_000);

  it('uninstall: a linked git hook, a linked .cursor/hooks folder and a linked hooks.json are not removed or rewritten through', async () => {
    quiet();
    w(victim, 'paradigm-hook', '#!/bin/sh\n# Paradigm pre-commit hook\nparadigm index\n');
    fs.symlinkSync(path.join(victim, 'paradigm-hook'), path.join(root, '.git', 'hooks', 'pre-commit'));
    w(victim, 'dir/paradigm-stop.sh', '#!/bin/sh\n# paradigm hook\n');
    fs.mkdirSync(path.join(root, '.cursor'));
    fs.symlinkSync(path.join(victim, 'dir'), path.join(root, '.cursor', 'hooks'));
    w(victim, 'hooks.json', JSON.stringify({ version: 1, hooks: { stop: [{ command: '.cursor/hooks/paradigm-stop.sh' }] } }));
    fs.symlinkSync(path.join(victim, 'hooks.json'), path.join(root, '.cursor', 'hooks.json'));
    const before = snapshot(victim);
    await hooksUninstallCommand({});
    await hooksUninstallCommand({ cursor: true });
    expect(snapshot(victim)).toBe(before);
    expect(fs.lstatSync(path.join(root, '.git', 'hooks', 'pre-commit')).isSymbolicLink()).toBe(true);
  }, 60_000);
});
