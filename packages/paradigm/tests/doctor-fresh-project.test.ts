/**
 * A project Paradigm has just created is told the truth about itself
 * (Paradigm 9.0 phase 1 closing measurement, findings H and I).
 *
 *  H. `paradigm doctor` and every SessionStart told a new project it had
 *     "never been migrated (13 steps pending)". `paradigm init` and `paradigm
 *     shift` now record the migrate state as current (#migrate-created).
 *  I. The generated CLAUDE.md named `portal.yaml` and `.paradigm/lore/` in a
 *     project that has neither, and doctor's stale-references reported its own
 *     generator; and the `Hook timings` row named the legacy
 *     `.paradigm/events/hook-timings.jsonl`, where the file no longer is.
 *
 * The first block runs the real CLI from source in an empty folder with an
 * isolated HOME, then the real SessionStart hook script.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as yaml from 'js-yaml';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runContextAudit } from '../src/commands/doctor/context-audit.js';
import { hookHealthChecks, hookRingDir, hookTimingChecks } from '../src/commands/doctor/hook-health.js';
import { claudeAdapter } from '../src/core/ide-adapters/claude.js';
import { agentsAdapter } from '../src/core/ide-adapters/agents.js';
import { loadParadigmFiles } from '../src/core/ide-adapters/index.js';
import { recordCreatedProject } from '../src/commands/migrate/created.js';
import { migrateRoot } from '../src/commands/migrate/runner.js';
import { migrations } from '../src/commands/migrate/migrations.js';
import { CLI_VERSION } from '../src/commands/migrate/detector.js';
import { SH, shellPath } from '../src/test-shell-utils.js';

const CLI = path.resolve(__dirname, '..', 'src', 'index.ts');
const TSX = pathToFileURL(createRequire(__filename).resolve('tsx')).href;
const SESSION_START = path.resolve(__dirname, '..', 'src', 'commands', 'hooks', 'scripts', 'claude-code-session-start.sh');

describe('a fresh `paradigm init` is current: it was never "never migrated" (finding H)', () => {
  let base: string;
  let root: string;
  let home: string;

  const run = (args: string[]) =>
    spawnSync(process.execPath, ['--import', TSX, CLI, ...args], {
      cwd: root,
      env: { ...process.env, HOME: home, USERPROFILE: home, PARADIGM_LEARNING_HOME: path.join(home, 'learning'), CI: '1', PARADIGM_SESSION_ID: '' },
      encoding: 'utf8',
      timeout: 120_000,
    });

  /** The real SessionStart hook, with no `paradigm` on PATH: it can only read the cache. */
  const sessionStart = (cwd: string, sid: string) =>
    spawnSync(SH, [shellPath(SESSION_START)], {
      input: JSON.stringify({ session_id: sid, cwd, hook_event_name: 'SessionStart', source: 'startup' }),
      cwd,
      env: { PATH: '/usr/bin:/bin', HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: '' } as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });

  beforeAll(() => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-fresh-init-')));
    root = path.join(base, 'project');
    home = path.join(base, 'home');
    fs.mkdirSync(root);
    fs.mkdirSync(home);
    spawnSync('git', ['init', '-q'], { cwd: root });
    const r = run(['init']);
    expect(r.status, r.stderr).toBe(0);
  }, 180_000);

  afterAll(() => {
    if (base) fs.rmSync(base, { recursive: true, force: true });
  });

  it('init wrote migrate.yaml: this CLI version, a `created` stamp, every versioned step marked not needed', () => {
    const state = yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'migrate.yaml'), 'utf8')) as {
      cliVersion: string;
      created: { cliVersion: string; at: string };
      applied: Array<{ id: string; cliVersion: string; notNeeded?: boolean }>;
      templates?: Record<string, string>;
    };
    expect(state.cliVersion).toBe(CLI_VERSION);
    expect(state.created.cliVersion).toBe(CLI_VERSION);
    const versioned = migrations.filter((m) => m.introducedIn !== 'evergreen' && (m.scope ?? 'project') === 'project').map((m) => m.id);
    expect(versioned.length).toBeGreaterThan(5);
    // the steps the measurement listed as "pending" on a new project
    for (const id of ['add-prompts-directory', 'add-tag-bank-config', 'add-lore-directory', 'add-tasks-directory', 'add-habits-directory', 'add-component-types-config']) {
      expect(versioned).toContain(id);
    }
    for (const id of versioned) {
      expect(state.applied.find((a) => a.id === id), id).toMatchObject({ cliVersion: CLI_VERSION, notNeeded: true });
    }
    // not run: init did not grow the folders those steps add
    for (const dir of ['prompts', 'tasks', 'habits']) expect(fs.existsSync(path.join(root, '.paradigm', dir)), dir).toBe(false);
    // the docs init installed are recorded, so a later update can tell an edit from Paradigm's text
    expect(Object.keys(state.templates ?? {}).length).toBeGreaterThan(0);
  });

  it('doctor: the Paradigm version row is ok, with 0 steps pending and no "never"', () => {
    const out = run(['doctor']);
    const text = `${out.stdout}\n${out.stderr}`;
    const row = text.split('\n').find((l) => l.includes('Paradigm version')) ?? '';
    expect(row).toContain(`project migrated with ${CLI_VERSION}, CLI is ${CLI_VERSION}, 0 steps pending`);
    expect(row).toMatch(/✓/);
    expect(text).not.toMatch(/migrated with never/);
    expect(text).not.toMatch(/has never been migrated/);
  }, 120_000);

  it('a status run finds nothing pending, and init installed no hooks to "refresh"', async () => {
    const { report } = await migrateRoot(root, { status: true });
    expect(report.steps.map((s) => s.id)).toEqual([]);
    expect(report.pending).toBe(0);
    expect(report.migratedWith).toBe(CLI_VERSION);
    expect(fs.existsSync(path.join(root, '.claude', 'hooks'))).toBe(false);
  }, 60_000);

  it('SessionStart prints no migrate line', () => {
    expect(fs.readFileSync(path.join(root, '.paradigm', '.migrate-status'), 'utf8').split('\n')[0]).toMatch(new RegExp(`^${CLI_VERSION.replace(/[.+]/g, '\\$&')} 0 ${CLI_VERSION.replace(/[.+]/g, '\\$&')} `));
    const r = sessionStart(root, 'fresh-1');
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/pending|never been migrated|paradigm migrate/);
  });

  it('control: a project made by an older version (no migrate.yaml) is still told, by doctor\'s status run and by SessionStart', async () => {
    const old = path.join(base, 'older');
    fs.mkdirSync(path.join(old, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(old, '.paradigm', 'config.yaml'), 'version: "1.0"\nproject: older\n');
    const { report } = await migrateRoot(old, { status: true });
    expect(report.migratedWith).toBeNull();
    expect(report.pending).toBeGreaterThan(5);
    // the cache `paradigm migrate --refresh-status` leaves for such a project
    fs.writeFileSync(path.join(old, '.paradigm', '.migrate-status'), `${CLI_VERSION} ${report.pending} never ${path.resolve(__dirname, '..', 'package.json')}\n`);
    const r = sessionStart(old, 'older-1');
    expect(r.stdout).toContain(`this project has never been migrated (${report.pending} steps pending)`);
  }, 60_000);
});

describe('recordCreatedProject', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
  const project = (): string => {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-created-')));
    dirs.push(d);
    fs.mkdirSync(path.join(d, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(d, '.paradigm', 'config.yaml'), 'version: "1.0"\nproject: p\n');
    return d;
  };

  it('never overwrites an existing record: a project an earlier version made is `paradigm migrate`\'s', async () => {
    const root = project();
    const before = 'version: "1.0"\ncliVersion: 8.4.0\nlastMigrated: "2026-11-01T00:00:00.000Z"\napplied: []\n';
    fs.writeFileSync(path.join(root, '.paradigm', 'migrate.yaml'), before);
    expect(await recordCreatedProject(root)).toEqual({ recorded: false, notNeeded: [] });
    expect(fs.readFileSync(path.join(root, '.paradigm', 'migrate.yaml'), 'utf8')).toBe(before);
  });

  it('does nothing outside a Paradigm project', async () => {
    const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-created-bare-')));
    dirs.push(bare);
    expect((await recordCreatedProject(bare)).recorded).toBe(false);
    expect(fs.existsSync(path.join(bare, '.paradigm'))).toBe(false);
  });

  it('a step added by a LATER version is not pre-marked: it is checked like any other', async () => {
    const root = project();
    const made = await recordCreatedProject(root);
    expect(made.recorded).toBe(true);
    const later = {
      id: 'later-step', introducedIn: '99.0.0', description: 'd', category: 'config' as const, auto: true,
      check: async () => ({ needed: true, reason: 'the project predates it' }),
      apply: async () => ({ status: 'skipped' as const, message: 'x' }),
    };
    const { report } = await migrateRoot(root, { status: true, registry: [...migrations, later] });
    expect(report.steps.map((s) => s.id)).toContain('later-step');
  }, 60_000);
});

describe('generated instructions name a path only when the project has it (finding I)', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

  /** A project at `balanced` (the level whose section names the most paths), with or without the two optional paths. */
  function project(opts: { portal: boolean; lore: boolean }): string {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-present-')));
    dirs.push(root);
    fs.mkdirSync(path.join(root, '.paradigm', 'specs'), { recursive: true });
    fs.mkdirSync(path.join(root, '.paradigm', 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'specs', 'symbols.md'), '# Symbols\n'); // init installs it; AGENTS.md points at it
    fs.writeFileSync(path.join(root, '.paradigm', 'config.yaml'), 'version: "1.0"\nproject: stockroom\nenforcement:\n  level: balanced\n');
    if (opts.portal) fs.writeFileSync(path.join(root, 'portal.yaml'), 'version: "1.0"\ngates: {}\nroutes: {}\n');
    if (opts.lore) fs.mkdirSync(path.join(root, '.paradigm', 'lore'), { recursive: true });
    return root;
  }
  const generate = (root: string): { claude: string; agents: string } => {
    const files = loadParadigmFiles(root)!;
    return { claude: claudeAdapter.generate(files), agents: agentsAdapter.generate(files) };
  };

  it('no portal.yaml and no lore folder (the measured project): neither file names them, and stale-references is ok', async () => {
    const root = project({ portal: false, lore: false });
    const { claude, agents } = generate(root);
    for (const text of [claude, agents]) {
      expect(text).not.toContain('portal.yaml');
      expect(text).not.toContain('.paradigm/lore');
    }
    // what each line says instead
    expect(claude).toContain('**First session:** Call `paradigm_status` \u2192 read `.paradigm/config.yaml`\n');
    expect(claude).toContain('- Add protected route \u2192 declare its gates with `paradigm_purpose` (op `portal_add_route`)');
    expect(claude).toContain('**Auth requires declared gates**');
    expect(claude).toContain('route code changed in a project with no portal file');
    expect(claude).not.toContain('no lore entry'); // the lore check runs only where the lore folder exists
    expect(claude).toContain('declare gates for a new route (`paradigm_purpose`, op `portal_add_route`)');

    fs.writeFileSync(path.join(root, 'CLAUDE.md'), claude);
    fs.writeFileSync(path.join(root, 'AGENTS.md'), agents);
    const stale = (await runContextAudit(root, { quiet: true, homeDir: root })).find((r) => r.check === 'stale-references');
    expect(stale?.status, JSON.stringify(stale?.details)).toBe('ok');
  });

  it('with both present the text names both, as before, and stale-references is ok', async () => {
    const root = project({ portal: true, lore: true });
    const { claude } = generate(root);
    expect(claude).toContain('portal.yaml            \u2192 Security/auth definitions');
    expect(claude).toContain('.paradigm/lore/        \u2192 Project timeline and history');
    expect(claude).toContain('\u2192 check `portal.yaml`');
    expect(claude).toContain('- Add protected route \u2192 update `portal.yaml` with gates');
    expect(claude).toContain('**Auth requires portal.yaml**');
    expect(claude).toContain('3+ changed source files and no lore entry (projects with .paradigm/lore/)');
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), claude);
    const stale = (await runContextAudit(root, { quiet: true, homeDir: root })).find((r) => r.check === 'stale-references');
    expect(stale?.status, JSON.stringify(stale?.details)).toBe('ok');
  });

  it('each path is judged alone', () => {
    const onlyLore = generate(project({ portal: false, lore: true })).claude;
    expect(onlyLore).not.toContain('portal.yaml');
    expect(onlyLore).toContain('.paradigm/lore/        \u2192 Project timeline and history');
    const onlyPortal = generate(project({ portal: true, lore: false })).claude;
    expect(onlyPortal).toContain('portal.yaml            \u2192 Security/auth definitions');
    expect(onlyPortal).not.toContain('.paradigm/lore');
  });

  it('a caller that does not know the project (no `present`) gets the full text', () => {
    const files = loadParadigmFiles(project({ portal: false, lore: false }))!;
    const { present: _present, ...unknown } = files;
    expect(claudeAdapter.generate(unknown)).toContain('portal.yaml            \u2192 Security/auth definitions');
  });
});

describe('the Hook timings doctor row names where the file really is (finding I)', () => {
  it('names the ring in the machine home, never the legacy .paradigm/events path', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-ring-')));
    try {
      fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
      const row = hookHealthChecks({ rootDir: root, homeDir: os.homedir() }).find((c) => c.name === 'Hook timings')!;
      const ring = path.join(hookRingDir(root), 'hook-timings.jsonl');
      expect(ring.startsWith(root + path.sep)).toBe(false); // not in the project
      expect(row.message).toMatch(/^No hook timing records yet \(.+hook-timings\.jsonl\)$/);
      expect(row.message).not.toContain('.paradigm/events/hook-timings.jsonl');
      const shown = /\((.+)\)$/.exec(row.message)![1];
      const home = os.homedir().split(path.sep).join('/');
      expect(shown.replace(/^~/, home)).toBe(ring.split(path.sep).join('/'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('a project that still has only the legacy ring is told that path', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-ring-legacy-')));
    try {
      const legacy = path.join(root, '.paradigm', 'events', 'hook-timings.jsonl');
      fs.mkdirSync(path.dirname(legacy), { recursive: true });
      fs.writeFileSync(legacy, '');
      if (hookRingDir(root) === path.dirname(legacy)) {
        expect(hookTimingChecks([], legacy, os.homedir())[0].message).toContain('.paradigm/events/hook-timings.jsonl');
      }
      // with no file given, no path is invented
      expect(hookTimingChecks([])[0].message).toBe('No hook timing records yet (hook-timings.jsonl in the machine home)');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
