/**
 * The migration mechanism (#migration-runner): one call per project, idempotent,
 * a dry run that writes nothing, version ordering, the worklist, home-scope
 * steps and the status cache. Every test runs under a temp HOME; none reads or
 * writes the developer's real ~/.paradigm or ~/.claude.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { MigrationStep, WorklistItem } from './types.js';
import { CLI_VERSION, loadMigrationState, orderSteps, stepsFor } from './detector.js';
import { migrateRoot } from './runner.js';
import { hookSurfaces, migrations, planTemplateDocs } from './migrations.js';
import { briefIndexDir } from '../../../../paradigm-mcp/src/utils/brief-index.js';
import { noteIndexDir } from '../../../../paradigm-mcp/src/utils/note-index.js';
import { promptBatch } from './worklist.js';
import { readMigrateStatusCache } from '../../../../paradigm-mcp/src/utils/migrate-state.js';
import { createAgentProfile, loadAgentProfile } from '../../../../paradigm-mcp/src/utils/agent-loader.js';
import { addNotebookEntry, loadNotebookEntries } from '../../../../paradigm-mcp/src/utils/notebook-loader.js';

let base: string;
let root: string;
let home: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

const w = (dir: string, rel: string, text: string): void => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

/** sha256 of every file under `dir` (the git index aside: reading status may refresh it). */
function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      const rel = path.relative(dir, p);
      if (rel === path.join('.git', 'index')) continue;
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { out[`${rel}/`] = 'dir'; walk(p); }
      else out[rel] = createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

function makeProject(dir: string): void {
  w(dir, '.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\ndiscipline: auto\n');
  w(dir, '.purpose', 'version: "2.0"\ncomponents:\n  thing:\n    description: a component\n    path: a.ts\n');
  w(dir, 'a.ts', 'export const a = 1;\n');
  w(dir, 'CLAUDE.md', '# fixture\n\nMy own notes.\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
}

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-mech-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  makeProject(root);
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

function step(over: Partial<MigrationStep> & { id: string }): MigrationStep {
  return {
    introducedIn: 'evergreen',
    description: over.id,
    category: 'format',
    auto: true,
    check: async () => ({ needed: false, reason: 'nothing' }),
    apply: async () => ({ status: 'skipped', message: 'nothing' }),
    ...over,
  };
}

describe('paradigm migrate: one call per project (real registry)', () => {
  it('a dry run lists what would change and writes nothing', async () => {
    const before = treeHash(base);
    const { report } = await migrateRoot(root, { dryRun: true });
    expect(treeHash(base)).toEqual(before);
    expect(report.dryRun).toBe(true);
    expect(report.pending).toBeGreaterThan(0);
    const ids = report.steps.map((s) => s.id);
    // the things a user would otherwise have to remember
    expect(ids).toEqual(expect.arrayContaining(['instruction-files', 'refresh-hooks', 'reindex']));
    expect(report.steps.every((s) => s.status === 'would-apply' || s.status === 'manual')).toBe(true);
    expect(report.filesChanged).toContain('CLAUDE.md');
    expect(report.filesChanged).toContain('.paradigm/migrate.yaml');
  }, 60_000);

  it('applies once, then a second run has nothing to do, changes no file and makes no backup', async () => {
    const first = (await migrateRoot(root, { apply: true })).report;
    expect(first.errors).toBe(0);
    expect(first.steps.filter((s) => s.status === 'applied').map((s) => s.id)).toEqual(expect.arrayContaining(['instruction-files', 'refresh-hooks', 'reindex']));
    expect(first.filesChanged).toContain('CLAUDE.md');
    expect(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8')).toContain('My own notes.');
    expect(fs.existsSync(path.join(root, '.paradigm', 'scan-index.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm', 'import-edges.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.claude', 'hooks', 'paradigm-session-start.sh'))).toBe(true);
    // never an editor the project does not use
    expect(fs.existsSync(path.join(root, '.cursor', 'hooks'))).toBe(false);
    expect(loadMigrationState(root)?.cliVersion).toBe(CLI_VERSION);

    const before = treeHash(root);
    const second = (await migrateRoot(root, { apply: true })).report;
    expect(second.pending).toBe(0);
    expect(second.steps).toEqual([]);
    expect(second.upToDate).toBe(true);
    expect(second.filesChanged).toEqual([]);
    expect(second.backups).toEqual([]);
    expect(treeHash(root)).toEqual(before);
    // and the dry run agrees
    expect((await migrateRoot(root, { dryRun: true })).report.pending).toBe(0);
  }, 120_000);

  it('every editor target, stale hooks and an active plugin: the dry run still writes nothing, apply refreshes only what Paradigm wrote, and a second run is clean', async () => {
    w(root, 'AGENTS.md', '# agents\n\nmine\n');
    w(root, '.windsurfrules', 'old rules\n');
    w(root, '.github/copilot-instructions.md', 'old copilot\n');
    w(root, '.cursor/rules/old.mdc', 'old\n');
    w(root, '.mcp.json', JSON.stringify({ mcpServers: { other: { command: 'x' } } }));
    // a Cursor hook Paradigm wrote long ago, and one the user wrote under a Paradigm name
    w(root, '.cursor/hooks/paradigm-stop.sh', '#!/bin/sh\n# Paradigm Cursor Stop Hook (v1)\nexit 0\n');
    w(root, '.cursor/hooks/paradigm-pretooluse.sh', '#!/bin/sh\n# my own script\nexit 0\n');
    // project-level Claude Code hooks, while the plugin provides them: the installer removes the stale copies
    w(root, '.claude/hooks/paradigm-stop.sh', '#!/bin/sh\n# Paradigm Claude Code Stop hook (old)\nexit 0\n');
    w(root, '.claude/settings.json', JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/paradigm-stop.sh"' }] }] } }, null, 2));
    w(home, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'paradigm@a-paradigm': true } }));
    // a real install has a record too; without one the plugin is not taken as active, and no project hook is removed
    w(home, '.claude/plugins/installed_plugins.json', JSON.stringify({ plugins: { 'paradigm@a-paradigm': [{ scope: 'user', version: '9.9.9' }] } }));
    w(home, '.claude/plugins/cache/a-paradigm/paradigm/9.9.9/hooks/hooks.json', '{}');
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', 'targets');

    const before = treeHash(base);
    const dry = (await migrateRoot(root, { dryRun: true })).report;
    expect(treeHash(base)).toEqual(before);
    expect(dry.filesChanged).toEqual(expect.arrayContaining(['AGENTS.md', '.windsurfrules', '.github/copilot-instructions.md', '.mcp.json', '.cursor/hooks/paradigm-stop.sh', '.claude/hooks/paradigm-stop.sh', '.claude/settings.json']));
    expect(dry.filesChanged).not.toContain('.cursor/hooks/paradigm-pretooluse.sh');

    const applied = (await migrateRoot(root, { apply: true })).report;
    expect(applied.errors).toBe(0);
    // what the dry run named is what changed (the dry run cannot see the index-dependent lines and the state file's content)
    for (const f of ['AGENTS.md', '.windsurfrules', '.github/copilot-instructions.md', '.mcp.json', '.cursor/hooks/paradigm-stop.sh', '.claude/settings.json']) expect(applied.filesChanged, f).toContain(f);
    expect(applied.filesChanged).toContain('.claude/hooks/paradigm-stop.sh (removed)');
    expect(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).toContain('mine');
    expect(fs.readFileSync(path.join(root, '.cursor/hooks/paradigm-pretooluse.sh'), 'utf8')).toContain('my own script');
    // the old copy went to this run's backup folder, at its path under the root: never beside the hook
    expect(fs.existsSync(path.join(root, '.cursor/hooks/paradigm-stop.sh.bak'))).toBe(false);
    const runs = fs.readdirSync(path.join(root, '.paradigm', 'migrate-backup')).filter((n) => n !== '.gitignore');
    expect(fs.readFileSync(path.join(root, '.paradigm', 'migrate-backup', runs[runs.length - 1], '.cursor/hooks/paradigm-stop.sh.bak'), 'utf8')).toContain('(v1)');
    expect(JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')).mcpServers.other).toEqual({ command: 'x' });
    expect(JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8')).permissions).toEqual({ allow: ['Bash(ls)'] });

    const after = treeHash(root);
    const second = (await migrateRoot(root, { apply: true })).report;
    expect(second.steps.map((x) => `${x.id}: ${(x.details ?? []).join(', ')}`)).toEqual([]);
    expect(second.filesChanged).toEqual([]);
    expect(treeHash(root)).toEqual(after);
  }, 120_000);

  it('writes the status cache the SessionStart hook reads, on apply and on the refresh', async () => {
    await migrateRoot(root, { refreshStatus: true });
    const stale = readMigrateStatusCache(root);
    expect(stale?.cliVersion).toBe(CLI_VERSION);
    expect(stale?.pending).toBeGreaterThan(0);
    expect(stale?.migratedWith).toBe('never');
    expect(stale?.pendingSteps).toContain('instruction-files');
    // the refresh wrote the cache and nothing else
    expect(fs.existsSync(path.join(root, '.paradigm', 'migrate.yaml'))).toBe(false);
    expect(git(root, 'status', '--porcelain', '--untracked-files=no')).toBe('');

    await migrateRoot(root, { apply: true });
    const fresh = readMigrateStatusCache(root);
    expect(fresh).toMatchObject({ cliVersion: CLI_VERSION, pending: 0, migratedWith: CLI_VERSION, pendingSteps: [] });
    expect(fs.existsSync(fresh!.cliPackageJson)).toBe(true);
    // gitignored: the cache never shows up as a change
    expect(git(root, 'status', '--porcelain')).not.toContain('.migrate-status');
  }, 120_000);

  it('keeps every existing flag: --only, --category, --force, --no-sync', async () => {
    const only = (await migrateRoot(root, { dryRun: true, only: ['reindex'] })).report;
    expect(only.steps.map((s) => s.id)).toEqual(['reindex']);
    const category = (await migrateRoot(root, { dryRun: true, category: 'hook' })).report;
    expect(category.steps.map((s) => s.id)).toEqual(['refresh-hooks']);
    const noSync = (await migrateRoot(root, { dryRun: true, noSync: true })).report;
    expect(noSync.steps.map((s) => s.id)).not.toContain('instruction-files');
    expect(noSync.steps.map((s) => s.id)).not.toContain('reindex');
    const forced = (await migrateRoot(root, { dryRun: true, force: true, only: ['add-lore-directory'] })).report;
    expect(forced.steps.map((s) => s.id)).toEqual(['add-lore-directory']);
  }, 60_000);
});

describe('step order and versions', () => {
  it('a 9.0.0 step runs after every earlier version and before the evergreen steps, wherever it is registered', async () => {
    const ran: string[] = [];
    const mk = (id: string, introducedIn: string): MigrationStep => step({
      id, introducedIn,
      check: async () => ({ needed: true, reason: `${id} needed` }),
      apply: async (_r, o) => { if (!o.dryRun) ran.push(id); return { status: o.dryRun ? 'skipped' : 'applied', message: `${id} done` }; },
    });
    // registered out of order on purpose
    const registry = [mk('fake-evergreen', 'evergreen'), mk('fake-v9', '9.0.0'), mk('fake-v7', '7.15.2'), mk('fake-v8', '8.5.0'), mk('fake-v10', '10.0.0')];
    expect(orderSteps(registry).map((s) => s.id)).toEqual(['fake-v7', 'fake-v8', 'fake-v9', 'fake-v10', 'fake-evergreen']);

    const dry = (await migrateRoot(root, { dryRun: true, registry })).report;
    expect(dry.steps.map((s) => [s.id, s.introducedIn, s.status])).toEqual([
      ['fake-v7', '7.15.2', 'would-apply'], ['fake-v8', '8.5.0', 'would-apply'], ['fake-v9', '9.0.0', 'would-apply'],
      ['fake-v10', '10.0.0', 'would-apply'], ['fake-evergreen', 'evergreen', 'would-apply'],
    ]);
    expect(ran).toEqual([]);

    const applied = (await migrateRoot(root, { apply: true, registry })).report;
    expect(ran).toEqual(['fake-v7', 'fake-v8', 'fake-v9', 'fake-v10', 'fake-evergreen']);
    expect(applied.steps.find((s) => s.id === 'fake-v9')).toMatchObject({ introducedIn: '9.0.0', status: 'applied' });
    const state = loadMigrationState(root)!;
    expect(state.applied.find((a) => a.id === 'fake-v9')).toMatchObject({ cliVersion: CLI_VERSION });

    // a versioned step is applied once; the evergreen one is checked again
    ran.length = 0;
    const again = (await migrateRoot(root, { apply: true, registry })).report;
    expect(ran).toEqual(['fake-evergreen']);
    expect(again.steps.map((s) => s.id)).toEqual(['fake-evergreen']);
  });

  it('the shipped registry is already in version order, with the follow-ups last', () => {
    const ordered = stepsFor('project').map((s) => s.id);
    expect(ordered).toEqual(migrations.filter((m) => (m.scope ?? 'project') === 'project').map((m) => m.id));
    expect(ordered.slice(-4)).toEqual(['reindex', 'instruction-files', 'description-over-size', 'work-map']);
    // the 9.0 steps (#migrate-v9-steps), in the spec's run order, project and home scope apart
    expect(migrations.filter((m) => m.introducedIn === '9.0.0' && (m.scope ?? 'project') === 'project').map((m) => m.id)).toEqual(['v9-config', 'v9-project-agents', 'v9-project-notebooks', 'v9-project-habits', 'v9-graduation', 'v9-protocols']);
    expect(stepsFor('home').map((s) => s.id)).toEqual(['v9-home-agents', 'v9-home-notebooks', 'v9-home-habits', 'v9-0-1-home-notebook-triggers']);
  });

  it('a failing step is reported and the run goes on', async () => {
    const registry = [
      step({ id: 'boom', introducedIn: '9.0.0', check: async () => ({ needed: true, reason: 'x' }), apply: async (_r, o) => { if (o.dryRun) return { status: 'skipped', message: 'would' }; throw new Error('kaboom'); } }),
      step({ id: 'after', introducedIn: '9.0.1', check: async () => ({ needed: true, reason: 'x' }), apply: async () => ({ status: 'applied', message: 'ok' }) }),
    ];
    const report = (await migrateRoot(root, { apply: true, registry })).report;
    expect(report.errors).toBe(1);
    expect(report.steps.map((s) => [s.id, s.status])).toEqual([['boom', 'error'], ['after', 'applied']]);
    expect(loadMigrationState(root)!.applied.map((a) => a.id)).toEqual(['after']);
  });
});

describe('worklist', () => {
  const item = (target: string): WorklistItem => ({ id: `agent-hand-edited:${target}`, kind: 'agent-hand-edited', target, why: 'left as it is', role: 'trainer', file: target });

  it('stores what a step emits, merges without duplicates, and drops an item when it is fixed', async () => {
    w(root, 'agents/a.txt', 'edited');
    w(root, 'agents/b.txt', 'edited');
    const emitter = step({
      id: 'fake-emitter',
      check: async () => ({ needed: fs.existsSync(path.join(root, 'trigger')), reason: 'trigger' }),
      apply: async (_r, o) => {
        if (o.dryRun) return { status: 'skipped', message: 'would' };
        fs.rmSync(path.join(root, 'trigger'));
        return { status: 'applied', message: 'ok', worklist: [item('agents/a.txt'), item('agents/b.txt')] };
      },
      stillNeeded: (r, i) => fs.readFileSync(path.join(r, i.target), 'utf8') === 'edited',
    });
    const derived = step({
      id: 'fake-derived',
      derive: async (r) => (fs.existsSync(path.join(r, 'too-long')) ? [{ id: 'description-over-size:#x', kind: 'description-over-size', target: '#x', why: 'long' }] : []),
    });
    const registry = [emitter, derived];
    w(root, 'trigger', '');
    w(root, 'too-long', '');

    const dry = await migrateRoot(root, { dryRun: true, registry });
    expect(dry.report.worklist).toMatchObject({ total: 1, stored: 0, derived: 1 });
    expect(fs.existsSync(path.join(root, '.paradigm', 'migrate.yaml'))).toBe(false);

    const first = await migrateRoot(root, { apply: true, registry });
    expect(first.report.worklist).toEqual({ total: 3, byKind: { 'agent-hand-edited': 2, 'description-over-size': 1 }, stored: 2, derived: 1 });
    const storedOnDisk = () => (yaml.load(fs.readFileSync(path.join(root, '.paradigm', 'migrate.yaml'), 'utf8')) as { worklist?: Array<Record<string, string>> }).worklist ?? [];
    // only the emitted items are stored, with the step id; the derived one never is
    expect(storedOnDisk().map((i) => [i.step, i.kind, i.target, i.role, i.file])).toEqual([
      ['fake-emitter', 'agent-hand-edited', 'agents/a.txt', 'trainer', 'agents/a.txt'],
      ['fake-emitter', 'agent-hand-edited', 'agents/b.txt', 'trainer', 'agents/b.txt'],
    ]);

    // the step emits the same items again: no duplicates
    w(root, 'trigger', '');
    const second = await migrateRoot(root, { apply: true, registry });
    expect(second.report.worklist.stored).toBe(2);
    expect(storedOnDisk()).toHaveLength(2);

    // someone fixes one item and the derived condition: both are gone on the next READ, with nothing written
    w(root, 'agents/a.txt', 'fixed');
    fs.rmSync(path.join(root, 'too-long'));
    const before = treeHash(root);
    const read = await migrateRoot(root, { status: true, registry });
    expect(treeHash(root)).toEqual(before);
    expect(read.worklist.map((i) => i.target)).toEqual(['agents/b.txt']);
    expect(read.report.worklist).toMatchObject({ total: 1, stored: 1, derived: 0 });
    // and from the file on the next applying run
    await migrateRoot(root, { apply: true, registry });
    expect(storedOnDisk().map((i) => i.target)).toEqual(['agents/b.txt']);

    expect(promptBatch(read.worklist, 5)).toContain('[agent-hand-edited] agents/b.txt');
  });

  it('the shipped example: a component description over 4,000 characters is derived, and clears when cut', async () => {
    w(root, '.purpose', `version: "2.0"\ncomponents:\n  thing:\n    description: ${'x'.repeat(4100)}\n    path: a.ts\n`);
    const over = await migrateRoot(root, { status: true });
    expect(over.worklist.filter((i) => i.kind === 'description-over-size')).toMatchObject([{ target: '#thing', step: 'description-over-size', derived: true, file: '.purpose' }]);
    w(root, '.purpose', 'version: "2.0"\ncomponents:\n  thing:\n    description: short\n    path: a.ts\n');
    const cut = await migrateRoot(root, { status: true });
    expect(cut.worklist.filter((i) => i.kind === 'description-over-size')).toEqual([]);
  }, 60_000);
});

describe("the work map's derived kinds on the worklist", () => {
  // @covers #migrate-worklist:round-trip seen output
  it('lists flows with no situation, refusals with no gate, invalid tags, prune candidates and files nobody owns, and each clears when its cause does', async () => {
    const AT = '@';
    w(root, '.purpose', [
      'version: "2.0"',
      'components:',
      '  cart:',
      '    description: The cart.',
      '    path: src/cart.ts',
      'flows:',
      '  checkout:',
      '    description: A person pays.',
      "    steps: ['#cart']",
      '',
    ].join('\n'));
    w(root, 'src/cart.ts', "export const cart = 1;\nrequireGate('ghost');\n");
    w(root, 'src/free.ts', 'export const free = 1;\n');
    w(root, 'tests/cart.test.ts', `// ${AT}covers #cart:round-trip seen record\nit('stores', () => {});\n`);
    w(root, 'tests/bad.test.ts', `// ${AT}covers #nobody:round-trip seen record\nit('x', () => {});\n`);
    w(root, 'tests/skipped.test.ts', "it.skip('x', () => {});\n");
    const before = treeHash(root);
    const read = await migrateRoot(root, { status: true });
    expect(treeHash(root)).toEqual(before);
    const mine = read.worklist.filter((i) => i.step === 'work-map');
    expect(mine.map((i) => [i.kind, i.target, i.derived])).toEqual([
      ['flow-no-situation', '$checkout', true],
      ['refusal-no-gate', '^ghost', true],
      ['tag-invalid', 'tests/bad.test.ts:1', true],
      ['prune-candidate', 'tests/skipped.test.ts', true],
      ['file-no-owner', '.', true],
    ]);
    expect(read.report.worklist.byKind).toMatchObject({ 'file-no-owner': 1, 'flow-no-situation': 1, 'prune-candidate': 1, 'refusal-no-gate': 1, 'tag-invalid': 1 });
    const prune = mine.find((i) => i.kind === 'prune-candidate');
    expect(prune?.why.startsWith('Candidate for a person to judge')).toBe(true);
    expect(prune?.why).not.toMatch(/\bsafe\b|covered|complete/i);
    // never stored: migrate.yaml holds none of them, even after an applying run
    await migrateRoot(root, { apply: true, noSync: true });
    const stored = fs.existsSync(path.join(root, '.paradigm/migrate.yaml')) ? fs.readFileSync(path.join(root, '.paradigm/migrate.yaml'), 'utf8') : '';
    expect(stored).not.toMatch(/prune-candidate|file-no-owner|flow-no-situation|tag-invalid|refusal-no-gate/);
    // the test files are as they were: nothing acts on a candidate
    expect(fs.existsSync(path.join(root, 'tests/skipped.test.ts'))).toBe(true);

    // fix each cause: the items are gone on the next read
    w(root, '.purpose', [
      'version: "2.0"',
      'components:',
      '  cart:',
      '    description: The cart.',
      '    path: [src/cart.ts, src/free.ts, a.ts]',
      'flows:',
      '  checkout:',
      '    description: A person pays.',
      "    steps: ['#cart']",
      '    situations:',
      '      - id: paid',
      '        when: A person pays.',
      '        expect:',
      '          - { medium: record, text: One order. }',
      '',
    ].join('\n'));
    w(root, 'src/cart.ts', 'export const cart = 1;\n');
    fs.rmSync(path.join(root, 'tests/bad.test.ts'));
    w(root, 'tests/skipped.test.ts', "it('x', () => {});\n");
    const fixed = await migrateRoot(root, { status: true });
    expect(fixed.worklist.filter((i) => i.step === 'work-map')).toEqual([]);
  }, 60_000);
});

describe('docs Paradigm installs (sync-templates)', () => {
  it('refreshes a doc unchanged since Paradigm wrote it, leaves one that may hold user text, and lists it for review', async () => {
    const templates = path.join(base, 'templates');
    w(templates, 'docs/patterns.md', 'patterns v2 for {{PROJECT_NAME}}\n');
    w(templates, 'docs/troubleshooting.md', 'troubleshooting v2\n');
    w(templates, 'docs/commands.md', 'served by MCP\n');
    w(templates, 'specs/logger.md', 'logger v2\n');
    const sha = (t: string) => createHash('sha256').update(t).digest('hex');
    w(root, '.paradigm/docs/patterns.md', 'patterns v1\n');
    w(root, '.paradigm/docs/troubleshooting.md', 'troubleshooting v1, plus MY notes\n');
    w(root, '.paradigm/docs/gone.md', 'an old doc\n');
    const recorded = { 'docs/patterns.md': sha('patterns v1\n'), 'docs/troubleshooting.md': sha('troubleshooting v1\n'), 'docs/gone.md': sha('an old doc\n') };

    const plan = await planTemplateDocs(root, recorded, templates);
    expect(plan.refresh).toEqual(['docs/patterns.md']);
    expect(plan.rendered['docs/patterns.md']).toBe('patterns v2 for project\n');
    expect(plan.left).toEqual(['docs/troubleshooting.md']);
    expect(plan.obsolete).toEqual(['docs/gone.md']);
    // new: installed, except what init leaves to the MCP server
    expect(plan.install).toEqual(['specs/logger.md']);
    // with no install record a differing doc is never overwritten
    expect((await planTemplateDocs(root, {}, templates)).left).toEqual(['docs/patterns.md', 'docs/troubleshooting.md']);
  });
});

describe('home-scope steps', () => {
  /** Adds a key to every roster file and notebook entry: the shape a 9.0 home step will have. */
  function homeStep(): MigrationStep {
    const targets = (h: string): string[] => {
      const out: string[] = [];
      for (const dir of ['agents', 'notebooks/fixture-agent']) {
        const abs = path.join(h, '.paradigm', dir);
        if (!fs.existsSync(abs)) continue;
        for (const f of fs.readdirSync(abs)) if (/\.(agent|yaml)$/.test(f)) out.push(`.paradigm/${dir}/${f}`);
      }
      return out.filter((rel) => !fs.readFileSync(path.join(h, rel), 'utf8').includes('definition:'));
    };
    return step({
      id: 'fake-home-agents',
      introducedIn: '9.0.0',
      scope: 'home',
      category: 'agent',
      check: async (h) => ({ needed: targets(h).length > 0, reason: `${targets(h).length} file(s)`, details: targets(h) }),
      apply: async (h, o, ctx) => {
        const files = targets(h);
        if (o.dryRun) return { status: 'skipped', message: `would add definition to ${files.length}`, filesModified: files };
        const { backupFile } = await import('./detector.js');
        for (const rel of files) {
          backupFile(ctx!, h, rel);
          fs.appendFileSync(path.join(h, rel), 'definition:\n  purpose: added by 9.0\n');
        }
        return { status: 'applied', message: `added definition to ${files.length}`, filesModified: files };
      },
    });
  }

  beforeEach(() => {
    // Written through the project path with the temp home as root: the agent loader fixes its GLOBAL directory at
    // import time (before this file points HOME at the sandbox), so `scope: 'global'` would write to the real home.
    createAgentProfile('fixture-agent', { role: 'Fixture', scope: 'project', rootDir: home });
    expect(fs.existsSync(path.join(home, '.paradigm', 'agents', 'fixture-agent.agent'))).toBe(true);
    addNotebookEntry('fixture-agent', { context: 'ctx', snippet: 'home note', concepts: ['fixture-concept'], tags: [], confidence: 0.9, provenance: { source: 'manual' } } as never, 'global');
  });

  it('never run from a project migrate: the project run reports them pending and leaves the home untouched', async () => {
    const registry = [homeStep(), step({ id: 'p', check: async () => ({ needed: true, reason: 'x' }), apply: async () => ({ status: 'applied', message: 'ok' }) })];
    const homeBefore = treeHash(home);
    const report = (await migrateRoot(root, { apply: true, registry })).report;
    expect(report.steps.map((s) => s.id)).toEqual(['p']);
    expect(report.homePending).toBe(1);
    expect(treeHash(home)).toEqual(homeBefore);
  });

  it('--home: a dry run writes nothing; apply keeps state and backups in the home; a second run makes no backup; the previous loaders still read the result', async () => {
    const registry = [homeStep()];
    const homeBefore = treeHash(home);
    const projectBefore = treeHash(root);
    const dry = (await migrateRoot(home, { scope: 'home', dryRun: true, registry })).report;
    expect(dry.steps).toMatchObject([{ id: 'fake-home-agents', status: 'would-apply', category: 'agent' }]);
    expect(dry.filesChanged).toEqual(expect.arrayContaining(['.paradigm/agents/fixture-agent.agent']));
    expect(treeHash(home)).toEqual(homeBefore);

    const applied = (await migrateRoot(home, { scope: 'home', apply: true, registry })).report;
    expect(applied.errors).toBe(0);
    expect(applied.filesChanged).toEqual(expect.arrayContaining(['.paradigm/agents/fixture-agent.agent', '.paradigm/migrate.yaml']));
    // state in the home, never in a project
    expect(loadMigrationState(home)?.applied.map((a) => a.id)).toEqual(['fake-home-agents']);
    expect(treeHash(root)).toEqual(projectBefore);
    // backups under ~/.paradigm/migrate-backup/<version>-<timestamp>/, holding the files as they were
    expect(applied.backups).toHaveLength(1);
    expect(applied.backups[0]).toMatch(new RegExp(`^\\.paradigm/migrate-backup/${CLI_VERSION.replace(/\./g, '\\.')}-\\d{4}-`));
    const backedUp = fs.readFileSync(path.join(home, applied.backups[0], '.paradigm', 'agents', 'fixture-agent.agent'), 'utf8');
    expect(backedUp).not.toContain('definition:');

    // the rule for every home step: the previous release's loaders still read the migrated home
    const profile = loadAgentProfile(home, 'fixture-agent');
    expect(profile).toMatchObject({ id: 'fixture-agent', role: 'Fixture' });
    const notes = loadNotebookEntries('fixture-agent', root);
    expect(notes.map((n) => n.snippet)).toEqual(['home note']);
    expect(notes[0].confidence).toBe(0.9);

    const backupsAfter = fs.readdirSync(path.join(home, '.paradigm', 'migrate-backup'));
    const stateAfter = treeHash(home);
    const second = (await migrateRoot(home, { scope: 'home', apply: true, registry })).report;
    expect(second.pending).toBe(0);
    expect(second.backups).toEqual([]);
    expect(fs.readdirSync(path.join(home, '.paradigm', 'migrate-backup'))).toEqual(backupsAfter);
    expect(treeHash(home)).toEqual(stateAfter);
  });

  it('with no home step registered, --home writes nothing at all; with the shipped ones and a home that needs none, only the version record', async () => {
    const homeBefore = treeHash(home);
    const none = (await migrateRoot(home, { scope: 'home', apply: true, registry: [] })).report;
    expect(none.steps).toEqual([]);
    expect(treeHash(home)).toEqual(homeBefore);
    // the fixture agent is not one of the six and its note has no derivable trigger: nothing to migrate
    const report = (await migrateRoot(home, { scope: 'home', apply: true })).report;
    expect(report.steps).toEqual([]);
    expect(report.backups).toEqual([]);
    const { '.paradigm/migrate.yaml': _state, ...rest } = treeHash(home);
    expect(rest).toEqual(homeBefore);
  });
});

describe('the command: branches, the trial guard, the worklist views, no prompt without a terminal', () => {
  const touch: MigrationStep = step({
    id: 'fake-touch', introducedIn: '9.0.0',
    check: async (r) => ({ needed: !fs.existsSync(path.join(r, 'migrated.txt')), reason: 'no migrated.txt' }),
    apply: async (r, o) => {
      if (o.dryRun) return { status: 'skipped', message: 'would write migrated.txt', filesCreated: ['migrated.txt'] };
      fs.writeFileSync(path.join(r, 'migrated.txt'), 'done\n');
      return { status: 'applied', message: 'wrote migrated.txt', filesCreated: ['migrated.txt'] };
    },
    derive: async () => [
      { id: 'note-no-trigger:a', kind: 'note-no-trigger', target: 'notes/a.yaml', why: 'no trigger could be derived', role: 'scholar', file: 'notes/a.yaml' },
      { id: 'note-no-trigger:b', kind: 'note-no-trigger', target: 'notes/b.yaml', why: 'no trigger could be derived' },
      { id: 'component-no-file:#x', kind: 'component-no-file', target: '#x', why: 'names no file' },
    ],
  });
  const savedCwd = process.cwd();
  const savedTrial = process.env.PARADIGM_TRIAL;
  const savedExit = process.exitCode;
  let output = '';
  let restore: (() => void) | undefined;

  /** Run `paradigm migrate` in the fixture; returns what it printed (stdout and stderr). */
  async function cli(options: Record<string, unknown>): Promise<string> {
    const { migrateCommand } = await import('./index.js');
    output = '';
    const out = process.stdout.write;
    const err = process.stderr.write;
    const capture = ((chunk: string | Uint8Array) => { output += String(chunk); return true; }) as typeof process.stdout.write;
    process.stdout.write = capture;
    process.stderr.write = capture;
    restore = () => { process.stdout.write = out; process.stderr.write = err; };
    try {
      await migrateCommand({ registry: [touch], ...options } as never);
    } finally {
      restore();
      restore = undefined;
    }
    return output;
  }

  beforeEach(() => { process.chdir(root); delete process.env.PARADIGM_TRIAL; process.exitCode = undefined; });
  afterEach(() => {
    restore?.();
    process.chdir(savedCwd);
    if (savedTrial === undefined) delete process.env.PARADIGM_TRIAL; else process.env.PARADIGM_TRIAL = savedTrial;
    process.exitCode = savedExit;
  });

  it('without --apply and without a terminal it never prompts: it prints the plan and writes nothing', async () => {
    expect(process.stdin.isTTY).not.toBe(true);
    const before = treeHash(root);
    const text = await cli({});
    expect(treeHash(root)).toEqual(before);
    expect(text).toContain('fake-touch');
    expect(text).toContain('Dry run');
    expect(text).toContain('paradigm migrate --apply');
  });

  it('a single project is migrated on the current branch; --branch asks for paradigm/migrate-<version>', async () => {
    git(root, 'checkout', '-q', '-b', 'feature');
    await cli({ apply: true });
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe('feature');
    expect(fs.existsSync(path.join(root, 'migrated.txt'))).toBe(true);
    expect(git(root, 'branch', '--list', 'paradigm/*')).toBe('');

    // as if never migrated
    fs.rmSync(path.join(root, 'migrated.txt'));
    fs.rmSync(path.join(root, '.paradigm', 'migrate.yaml'));
    const text = await cli({ apply: true, branch: true });
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe(`paradigm/migrate-${CLI_VERSION}`);
    expect(text).toContain('not committed, not pushed');
    // nothing left to do: --branch makes no empty branch
    git(root, 'checkout', '-q', 'feature');
    git(root, 'branch', '-q', '-D', `paradigm/migrate-${CLI_VERSION}`);
    await cli({ apply: true, branch: true });
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe('feature');
    expect(git(root, 'branch', '--list', 'paradigm/*')).toBe('');
  });

  it('PARADIGM_TRIAL=1 refuses the default branch and a dirty tree; so does --refuse-default-branch (the MCP apply op)', async () => {
    process.env.PARADIGM_TRIAL = '1';
    expect(await cli({ apply: true })).toContain('on the default branch (main)');
    expect(process.exitCode).toBe(1);
    expect(fs.existsSync(path.join(root, 'migrated.txt'))).toBe(false);

    git(root, 'checkout', '-q', '-b', 'trial');
    fs.writeFileSync(path.join(root, 'a.ts'), 'export const a = 2;\n');
    expect(await cli({ apply: true })).toContain('uncommitted changes to tracked files');
    expect(fs.existsSync(path.join(root, 'migrated.txt'))).toBe(false);
    git(root, 'checkout', '-q', '--', 'a.ts');
    process.exitCode = undefined;
    await cli({ apply: true });
    expect(fs.existsSync(path.join(root, 'migrated.txt'))).toBe(true);
    expect(process.exitCode).toBeUndefined();

    delete process.env.PARADIGM_TRIAL;
    fs.rmSync(path.join(root, 'migrated.txt'));
    fs.rmSync(path.join(root, '.paradigm', 'migrate.yaml'));
    git(root, 'checkout', '-q', 'main');
    const refused = JSON.parse(await cli({ apply: true, json: true, refuseDefaultBranch: true })) as { refused: string };
    expect(refused.refused).toContain('on the default branch (main)');
    expect(fs.existsSync(path.join(root, 'migrated.txt'))).toBe(false);
  });

  it('--worklist groups by kind with counts; --next gives a prompt-ready batch; --json is one document; none of them writes', async () => {
    const before = treeHash(root);
    const grouped = await cli({ worklist: true });
    expect(grouped).toMatch(/component-no-file.*\(1\)/);
    expect(grouped).toMatch(/note-no-trigger.*\(2\)/);
    expect(grouped).toContain('3 items');
    const batch = await cli({ worklist: true, next: '2' });
    expect(batch).toContain('Work these 2 item(s) from the Paradigm migration worklist (3 in total).');
    expect(batch).toContain('1. [note-no-trigger] notes/a.yaml'); // the item that names a file comes first
    expect(batch).toContain('Role: scholar');
    const doc = JSON.parse(await cli({ worklist: true, json: true })) as { total: number; byKind: Record<string, number>; items: Array<{ step: string; derived: boolean }> };
    expect(doc).toMatchObject({ total: 3, byKind: { 'component-no-file': 1, 'note-no-trigger': 2 } });
    expect(doc.items.every((i) => i.step === 'fake-touch' && i.derived)).toBe(true);
    expect(treeHash(root)).toEqual(before);
  });

  it('--json prints one parseable document for a dry run and for an apply', async () => {
    const dry = JSON.parse(await cli({ dryRun: true, json: true })) as { dryRun: boolean; steps: Array<{ id: string; status: string }> };
    expect(dry).toMatchObject({ dryRun: true, steps: [{ id: 'fake-touch', status: 'would-apply' }] });
    const applied = JSON.parse(await cli({ apply: true, json: true })) as { dryRun: boolean; filesChanged: string[] };
    expect(applied.dryRun).toBe(false);
    expect(applied.filesChanged).toEqual(expect.arrayContaining(['migrated.txt', '.paradigm/migrate.yaml']));
  });
});

describe('a config that does not load', () => {
  it('is a worklist item for a person, not a failed run', async () => {
    w(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: [unclosed\n');
    const { report, worklist } = await migrateRoot(root, { dryRun: true });
    expect(report.errors).toBe(0);
    expect(report.steps.map((s) => s.id)).not.toContain('instruction-files');
    expect(worklist.find((i) => i.kind === 'config-unreadable')).toMatchObject({ target: '.paradigm/config.yaml', step: 'instruction-files' });
  }, 60_000);
});

describe('the pending steps that are not pending (9.0.1)', () => {
  let dir: string;
  let learning: string;
  const savedLearning = process.env.PARADIGM_LEARNING_HOME;
  const step = (id: string): MigrationStep => migrations.find((m) => m.id === id)!;
  const ctxWith = (appliedThisRun: string[]) => ({ scope: 'project' as const, appliedThisRun, state: null, cliVersion: CLI_VERSION, backupDir: dir });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v901-pending-'));
    learning = fs.mkdtempSync(path.join(os.tmpdir(), 'v901-learning-'));
    process.env.PARADIGM_LEARNING_HOME = learning;
  });
  afterEach(() => {
    if (savedLearning === undefined) delete process.env.PARADIGM_LEARNING_HOME; else process.env.PARADIGM_LEARNING_HOME = savedLearning;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(learning, { recursive: true, force: true });
  });

  it('reindex: its check reads the project index and the machine-home indexes that reindex writes, and only a step applied in this run makes it needed', async () => {
    fs.mkdirSync(path.join(dir, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.paradigm/config.yaml'), 'version: "2.0"\nproject: fixture\n');
    for (const f of ['scan-index.json', 'navigator.yaml', 'import-edges.json', 'map.json']) fs.writeFileSync(path.join(dir, '.paradigm', f), '{}\n');
    // the brief and note indexes live in the machine home: until reindex has written them, a rebuild is needed
    expect(await step('reindex').check(dir, ctxWith([]))).toMatchObject({ needed: true });
    fs.mkdirSync(briefIndexDir(dir), { recursive: true });
    fs.mkdirSync(noteIndexDir(dir), { recursive: true });
    expect(await step('reindex').check(dir, ctxWith([]))).toMatchObject({ needed: false });
    // a step pending in a status run is not a reason for a rebuild; one applied in this run is
    expect(await step('reindex').check(dir, ctxWith(['refresh-hooks']))).toMatchObject({ needed: true });
  });

  it('a status run does not list reindex when no step applied in it', async () => {
    fs.mkdirSync(path.join(dir, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.paradigm/config.yaml'), 'version: "2.0"\nproject: fixture\n');
    fs.mkdirSync(briefIndexDir(dir), { recursive: true });
    fs.mkdirSync(noteIndexDir(dir), { recursive: true });
    for (const f of ['scan-index.json', 'navigator.yaml', 'import-edges.json', 'map.json']) fs.writeFileSync(path.join(dir, '.paradigm', f), '{}\n');
    const { report } = await migrateRoot(dir, { status: true });
    // other steps may be pending in this project; reindex is not one of them
    expect(report.steps.map((s) => s.id)).not.toContain('reindex');
  });

  it('refresh-hooks: a project whose hooks come from the plugin gets no Claude Code install; its own hooks are still refreshed', () => {
    const plugins = path.join(os.homedir(), '.claude', 'plugins');
    fs.mkdirSync(plugins, { recursive: true });
    fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ plugins: { 'paradigm@ascend42': [{ scope: 'user', version: '9.0.0' }] } }));
    // the plugin provides the hooks only when enabled (enabledPlugins in the user settings)
    fs.writeFileSync(path.join(os.homedir(), '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'paradigm@ascend42': true } }));
    expect(hookSurfaces(dir)).toEqual({ claudeCode: false, cursor: false });
    // a project that installed its own Claude Code hooks is still a surface to refresh
    fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'hooks', 'paradigm-stop.sh'), '#!/bin/sh\n');
    expect(hookSurfaces(dir).claudeCode).toBe(true);
    fs.rmSync(path.join(dir, '.claude'), { recursive: true, force: true });
    // no plugin and no hooks at all: the default surface is still Claude Code
    fs.rmSync(path.join(plugins, 'installed_plugins.json'));
    expect(hookSurfaces(dir).claudeCode).toBe(true);
  });

  it('learning-stores-7.12: the reason names the command that acts on it', async () => {
    fs.mkdirSync(path.join(dir, '.paradigm', 'wisdom', 'decisions'), { recursive: true });
    const r = await step('learning-stores-7.12').check(dir);
    expect(r).toMatchObject({ needed: true });
    expect(r.reason).toContain('paradigm migrate learning-stores --dry-run');
  });

  it('refresh-hooks: a git project whose hooks come from the plugin, with none of its own installed, is not pending', async () => {
    const plugins = path.join(os.homedir(), '.claude', 'plugins');
    fs.mkdirSync(plugins, { recursive: true });
    fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ plugins: { 'paradigm@ascend42': [{ scope: 'user', version: '9.0.0' }] } }));
    fs.writeFileSync(path.join(os.homedir(), '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'paradigm@ascend42': true } }));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    const r = await step('refresh-hooks').check(dir, ctxWith([]));
    expect(r).toMatchObject({ needed: false });
  });

  it('reindex: a project made by init --quick (no generated index yet) is not pending', async () => {
    // init --quick records the project as created and leaves the index to shift: migrate must not call it pending
    fs.mkdirSync(path.join(dir, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.paradigm/config.yaml'), 'version: "2.0"\nproject: fixture\n');
    const { recordCreatedProject } = await import('./created.js');
    expect((await recordCreatedProject(dir)).recorded).toBe(true);
    // A status run applies nothing, so the reindex is not needed by it.
    const { report: status } = await migrateRoot(dir, { status: true });
    expect(status.steps.map((s) => s.id)).not.toContain('reindex');
    // A dry run lists the reindex only as a follow-up of a step that would apply (the rule since 9.0.2).
    const { report } = await migrateRoot(dir, { dryRun: true });
    const wouldApply = report.steps.some((s) => s.status === 'would-apply' && !s.followUp);
    expect(report.steps.some((s) => s.id === 'reindex')).toBe(wouldApply);
  });

  it('advisory steps: the pending count and the listed steps agree (a manual step is listed as advisory, not counted)', async () => {
    fs.mkdirSync(path.join(dir, '.paradigm', 'wisdom', 'decisions'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.paradigm/config.yaml'), 'version: "2.0"\nproject: fixture\n');
    const { report } = await migrateRoot(dir, { status: true });
    const counted = report.steps.filter((s) => s.status !== 'manual').length;
    expect(report.steps.some((s) => s.id === 'learning-stores-7.12' && s.status === 'manual')).toBe(true);
    expect(report.pending).toBe(counted);
  });
});

