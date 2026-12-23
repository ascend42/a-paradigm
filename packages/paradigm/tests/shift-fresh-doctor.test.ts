/**
 * A fresh `paradigm shift` must pass its own doctor's setup checks (T-2026-12-13-001).
 * Found in two brand-new repos on 2026-12-13: the generated instruction files
 * pointed at files init never copies (docs/commands.md and prompts/, both MCP-served),
 * at generated state before the first reindex (navigator.yaml, probe-index.json),
 * `learning:` was an unrecognized config key, and specs/ had no .index.yaml.
 * Also: a hand-written CLAUDE.md survives shift (T-2026-11-24-004 item 1).
 * Runs the real CLI from source in an empty folder with an isolated HOME.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runContextAudit } from '../src/commands/doctor/context-audit.js';
import { validateConfig } from '../src/core/config-schema.js';

const CLI = path.resolve(__dirname, '..', 'src', 'index.ts');
// tsx is a devDependency of this package; resolve it here, not from the temp project.
const TSX = pathToFileURL(createRequire(__filename).resolve('tsx')).href;
const HAND_WRITTEN = '# My project\n\nRead the design brief before anything else.\n';
let root: string;
let home: string;

const run = (args: string[]) =>
  spawnSync(process.execPath, ['--import', TSX, CLI, ...args], {
    cwd: root,
    env: { ...process.env, HOME: home, USERPROFILE: home, PARADIGM_LEARNING_HOME: path.join(home, 'learning'), CI: '1' },
    encoding: 'utf8',
    timeout: 120_000,
  });

beforeAll(() => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-fresh-shift-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  fs.mkdirSync(root);
  fs.mkdirSync(home);
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), HAND_WRITTEN, 'utf8');
  const r = run(['shift', '--no-prompt', '--quick']);
  expect(r.status, r.stderr).toBe(0);
}, 180_000);

afterAll(() => {
  if (root) fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

describe('a fresh paradigm shift passes its own doctor', () => {
  // @covers #internal-commands:entry via cli:shift
  it('has no dead path references in the instruction files it generated', async () => {
    const results = await runContextAudit(root, { quiet: true, homeDir: home });
    const stale = results.find((r) => r.check === 'stale-references');
    expect(stale?.status, JSON.stringify(stale?.details)).toBe('ok');
  });

  it('writes a config.yaml with no unrecognized keys, including learning', () => {
    const cfg = path.join(root, '.paradigm', 'config.yaml');
    const content = fs.readFileSync(cfg, 'utf8');
    const withLearning = /^learning:/m.test(content) ? content : `${content}\nlearning:\n  visibility: private\n`;
    expect(validateConfig(withLearning).warnings).toEqual([]);
  });

  it('ships an .index.yaml for every docs-class directory it creates', () => {
    for (const dir of ['specs', 'implementation-guides', 'prompts', 'decisions']) {
      const p = path.join(root, '.paradigm', dir);
      if (fs.existsSync(p)) expect(fs.existsSync(path.join(p, '.index.yaml')), dir).toBe(true);
    }
  });

  it('keeps a hand-written CLAUDE.md and puts Paradigm in its managed region after it (T-2026-11-24-004 item 1)', () => {
    const text = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    expect(text.startsWith(HAND_WRITTEN)).toBe(true);
    expect(text).toMatch(/<!-- paradigm:begin[^\n]*-->\n# project - Claude Context/);
    expect(text.trimEnd().endsWith('<!-- paradigm:end -->')).toBe(true);
    const again = run(['sync', 'claude']);
    expect(again.status, again.stderr).toBe(0);
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toBe(text);
  }, 120_000);

  // @covers #doctor-claude-hooks-migration:entry via cli:doctor
  it('doctor reports none of the setup findings', () => {
    const out = run(['doctor']);
    const text = `${out.stdout}\n${out.stderr}`;
    expect(text).not.toMatch(/stale-references\s+\d+ dead path/);
    expect(text).not.toMatch(/Unrecognized config key/);
    expect(text).not.toMatch(/Prompts directory not found/);
    expect(text).not.toMatch(/missing \.index\.yaml/);
    // 9.0: a project shift has just created was never "never migrated" (#migrate-created)
    expect(text).toMatch(/Paradigm version\s+project migrated with (\S+), CLI is \1, 0 steps pending/);
    expect(text).not.toMatch(/migrated with never/);
    expect(fs.readFileSync(path.join(root, '.paradigm', '.migrate-status'), 'utf8')).toMatch(/^\S+ 0 \S+ /);
  }, 120_000);

  // @covers #internal-commands:entry via cli:sync
  it('a bare sync after shift regenerates what shift wrote, with no backups and copilot-instructions in a region (T-2026-12-13-002)', () => {
    const before = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    const r = run(['sync', '--no-mcp']);
    expect(r.status, r.stderr).toBe(0);
    for (const rel of ['CLAUDE.md', 'AGENTS.md', '.windsurfrules', '.cursor/rules', '.github/copilot-instructions.md']) {
      expect(fs.existsSync(path.join(root, rel)), rel).toBe(true);
    }
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(root, '.github', 'copilot-instructions.md'), 'utf8')).toMatch(/^<!-- paradigm:begin/);
    // shift's AGENTS.md placeholder is replaced, not kept above the region
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toMatch(/^<!-- paradigm:begin/);
    const backups = path.join(root, '.paradigm', 'backups');
    expect(fs.existsSync(backups) ? fs.readdirSync(backups) : []).toEqual([]);
  }, 120_000);
});

