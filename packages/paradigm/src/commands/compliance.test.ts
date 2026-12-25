// #compliance-check-timings: `paradigm compliance-check --timings` reports where the time went.
// Without the flag the JSON the Stop hooks parse must be exactly what it was.
import { sessionStateFile } from '../../../paradigm-mcp/src/utils/session-state.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { complianceCheckCommand, SectionTimer, type ComplianceTimings } from './compliance.js';
import { createTempProject } from '../test-utils.js';

const realHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let fakeHome = '';
let rootDir = '';
let printed: string[] = [];
let written: string[] = [];

beforeEach(() => {
  fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'compliance-home-'));
  process.env.HOME = fakeHome;
  process.env.USERPROFILE = fakeHome;
  rootDir = createTempProject({ withPurpose: true }).rootDir;
  fs.writeFileSync(
    path.join(rootDir, 'portal.yaml'),
    'version: 1.0.0\ngates:\n  signed-in:\n    description: a session exists\n',
    'utf8',
  );
  fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'src', '.purpose'), 'components:\n  api:\n    gates: [^signed-in]\n', 'utf8');
  vi.spyOn(process, 'cwd').mockReturnValue(rootDir);
  printed = [];
  written = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { printed.push(args.join(' ')); });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
    written.push(String(chunk));
    return true;
  }) as typeof process.stdout.write);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const [k, v] of Object.entries(realHome)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  fs.rmSync(fakeHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function jsonResult(): Record<string, unknown> {
  const line = printed.find((l) => l.startsWith('{'));
  if (!line) throw new Error('no JSON line printed');
  return JSON.parse(line) as Record<string, unknown>;
}

describe('compliance-check --timings', () => {
  it('without --timings the JSON has exactly the keys it had before', async () => {
    await complianceCheckCommand({ json: true, autoHeal: true, trigger: 'on-stop' });
    expect(Object.keys(jsonResult()).sort()).toEqual(['drift', 'habits', 'portal', 'structuredViolations', 'violations']);
  });

  it('with --timings the JSON gains a timings key and nothing else changes', async () => {
    await complianceCheckCommand({ json: true, autoHeal: true, trigger: 'on-stop' });
    const plain = jsonResult();
    printed = [];
    await complianceCheckCommand({ json: true, autoHeal: true, trigger: 'on-stop', timings: true });
    const timed = jsonResult();
    const { timings, ...rest } = timed as { timings: ComplianceTimings } & Record<string, unknown>;
    // sentinel recording may differ in a count between two runs; every other field is identical
    expect(Object.keys(rest).sort()).toEqual(Object.keys(plain).sort());
    expect(rest.portal).toEqual(plain.portal);
    expect(rest.drift).toEqual(plain.drift);
    expect(rest.violations).toEqual(plain.violations);

    expect(timings.startupMs).toBeGreaterThan(0);
    expect(timings.commandMs).toBeGreaterThanOrEqual(0);
    const names = timings.sections.map((s) => s.section);
    for (const expected of ['habits', 'habits.load', 'habits.evaluate', 'drift', 'portal', 'portal.file-list', 'portal.gate-files', 'portal.references', 'portal.nested-declared']) {
      expect(names).toContain(expected);
    }
    // Where the portal check's file list came from: this fixture is not a git repository
    expect(timings.fileList?.source).toBe('walk');
    expect(timings.fileList?.fallbackReason).toBe('not-a-git-repo');
    expect(timings.fileList?.files).toBeGreaterThan(0);
    // No learning pass was asked for, so none is timed
    expect(names).not.toContain('learn');
    for (const s of timings.sections) {
      expect(typeof s.ms).toBe('number');
      expect(s.ms).toBeGreaterThanOrEqual(0);
    }
    // Top-level sections run one after another inside the command
    const topLevel = timings.sections.filter((s) => !s.section.includes('.')).reduce((sum, s) => sum + s.ms, 0);
    expect(topLevel).toBeLessThanOrEqual(timings.commandMs + 1);
  });

  it('the human report prints a Timings block only with --timings', async () => {
    await complianceCheckCommand({ trigger: 'on-stop' });
    expect(written.join('')).not.toContain('Timings');
    await complianceCheckCommand({ trigger: 'on-stop', timings: true });
    const text = written.join('');
    expect(text).toContain('Timings');
    expect(text).toContain('portal.gate-files');
    expect(text).toContain('start-up');
    expect(text).toContain('directory walk');
    expect(text).toContain('not a git repository');
  });
});

describe('SectionTimer', () => {
  it('records a section even when the timed function throws', async () => {
    const timer = new SectionTimer();
    expect(() => timer.timeSync('boom', () => { throw new Error('x'); })).toThrow('x');
    await expect(timer.time('async-boom', async () => { throw new Error('y'); })).rejects.toThrow('y');
    expect(timer.timeSync('ok', () => 7)).toBe(7);
    expect(timer.sections.map((s) => s.section)).toEqual(['boom', 'async-boom', 'ok']);
  });
});

// 9.0 slice 1.5 (inventory H20, H21, contradiction 8): this repository's two
// `block` habits, read from its own definition files, on the Stop path.
describe('compliance-check on-stop: the project block habits can block', () => {
  const repo = path.resolve(__dirname, '..', '..', '..', '..');
  const { execFileSync } = require('child_process') as typeof import('child_process');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: rootDir, stdio: ['ignore', 'pipe', 'ignore'] });
  const pkg = (version: string, license = 'MIT') => `{\n  "name": "x",\n  "version": "${version}",\n  "license": "${license}"\n}\n`;
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(rootDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(rootDir, rel), body);
  };
  const CLI = 'packages/paradigm/package.json';
  const MCP = 'packages/paradigm-mcp/package.json';
  const PLUGIN = 'plugins/paradigm/.claude-plugin/plugin.json';

  beforeEach(() => {
    fs.mkdirSync(path.join(rootDir, '.paradigm', 'habits'), { recursive: true });
    fs.copyFileSync(path.join(repo, '.paradigm', 'habits.yaml'), path.join(rootDir, '.paradigm', 'habits.yaml'));
    fs.copyFileSync(
      path.join(repo, '.paradigm', 'habits', 'release-version-bump.habit'),
      path.join(rootDir, '.paradigm', 'habits', 'release-version-bump.habit'),
    );
    write(CLI, pkg('1.0.0'));
    write(MCP, pkg('1.0.0'));
    write(PLUGIN, pkg('1.0.0'));
    git('init', '-q');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    git('config', 'commit.gpgsign', 'false');
    git('add', '-A');
    git('commit', '-q', '-m', 'init');
  });

  async function stop(): Promise<{ blocks: boolean; marker: string | null; byId: Record<string, { result: string; reason: string }>; violations: string[] }> {
    printed = [];
    const { clearHabitsCache } = await import('../core/habits/index.js');
    clearHabitsCache();
    await complianceCheckCommand({ json: true, trigger: 'on-stop' });
    const res = jsonResult() as {
      violations: string[];
      habits: { evaluation: { blocksCompletion: boolean }; habits: Array<{ id: string; result: string; reason: string }> };
    };
    const markerPath = path.join(rootDir, '.paradigm', '.habits-blocking');
    return {
      blocks: res.habits.evaluation.blocksCompletion,
      marker: fs.existsSync(markerPath) ? fs.readFileSync(markerPath, 'utf8') : null,
      byId: Object.fromEntries(res.habits.habits.map((h) => [h.id, { result: h.result, reason: h.reason }])),
      violations: res.violations,
    };
  }

  it('sync-plugin-version: blocks when the CLI version line changed and plugin.json did not; not otherwise', async () => {
    // a source edit only: neither habit applies
    write('src/a.ts', 'export const a = 1;\n');
    let r = await stop();
    expect(r.byId['sync-plugin-version'].result).toBe('followed');
    expect(r.byId['sync-plugin-version'].reason).toMatch(/Not applicable/);
    expect(r.byId['release-version-bump'].result).toBe('followed');
    expect(r.blocks).toBe(false);
    expect(r.marker).toBeNull();

    // package.json changed on another line: still does not apply
    write(CLI, pkg('1.0.0', 'ISC'));
    r = await stop();
    expect(r.byId['sync-plugin-version'].result).toBe('followed');
    expect(r.blocks).toBe(false);

    // the version line changed, plugin.json untouched: blocks, with something to act on
    write(CLI, pkg('1.0.1'));
    r = await stop();
    expect(r.byId['sync-plugin-version'].result).toBe('skipped');
    expect(r.blocks).toBe(true);
    expect(r.marker).toContain('Sync Claude Plugin Version');
    expect(r.marker).toContain(PLUGIN);
    expect(r.violations.join('\n')).toContain('Blocking habit not satisfied: Sync Claude Plugin Version');

    // plugin.json touched on another line only: the versions still disagree
    write(PLUGIN, pkg('1.0.0', 'ISC'));
    expect((await stop()).blocks).toBe(true);

    // both version lines changed: passes and the marker is cleared
    write(PLUGIN, pkg('1.0.1'));
    r = await stop();
    expect(r.byId['sync-plugin-version'].result).toBe('followed');
    expect(r.blocks).toBe(false);
    expect(r.marker).toBeNull();
  });

  it('release-version-bump: blocks when another package version changed and the CLI version did not', async () => {
    write(MCP, pkg('1.0.1'));
    let r = await stop();
    expect(r.byId['release-version-bump'].result).toBe('skipped');
    expect(r.byId['sync-plugin-version'].result).toBe('followed'); // the CLI version did not change
    expect(r.blocks).toBe(true);
    expect(r.marker).toContain('Bump Package Versions');

    write(CLI, pkg('1.0.1'));
    write(PLUGIN, pkg('1.0.1'));
    r = await stop();
    expect(r.byId['release-version-bump'].result).toBe('followed');
    expect(r.blocks).toBe(false);
  });

  // @covers #hook-advisory:round-trip seen file
  it('a missed `warn` habit is left in .habits-warned for the Stop advisory, and cleared once followed (9.0)', async () => {
    const warned = path.join(rootDir, '.paradigm', '.habits-warned');
    const started = sessionStateFile(rootDir, 'warn-sid', 'started');
    fs.mkdirSync(path.dirname(started), { recursive: true });
    fs.writeFileSync(started, '');
    const before = new Date(Date.now() - 600_000);
    fs.utimesSync(started, before, before);
    for (const f of ['src/a.ts', 'src/b.ts', 'src/c.ts']) write(f, 'export const x = 1;\n');
    fs.writeFileSync(sessionStateFile(rootDir, 'warn-sid', 'touched'), 'src/a.ts\nsrc/b.ts\nsrc/c.ts\n');
    const prev = process.env.PARADIGM_SESSION_ID;
    process.env.PARADIGM_SESSION_ID = 'warn-sid';
    try {
      let r = await stop();
      expect(r.byId['record-lore-for-significant'].result).toBe('skipped');
      expect(r.blocks).toBe(false); // warn never blocks
      expect(fs.readFileSync(warned, 'utf8')).toMatch(/^Record Lore[^\n]*: /);

      // this session records lore: followed, and the file is gone
      // the entry goes in today's date folder: the check skips folders older than a day before the session start
      const today = new Date().toISOString().slice(0, 10);
      write(`.paradigm/lore/entries/${today}/L-now.lore`, 'id: L-now\ntitle: t\n');
      r = await stop();
      expect(r.byId['record-lore-for-significant'].result).toBe('followed');
      expect(fs.existsSync(warned)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.PARADIGM_SESSION_ID;
      else process.env.PARADIGM_SESSION_ID = prev;
    }
  });

  it('reports how the context was scoped and what was not known', async () => {
    write('src/a.ts', 'export const a = 1;\n');
    write('src/b.ts', 'export const b = 1;\n');
    write('src/c.ts', 'export const c = 1;\n');
    printed = [];
    await complianceCheckCommand({ json: true, trigger: 'on-stop' });
    const habits = (jsonResult() as { habits: { session: { id: string | null; filesScope: string; notKnown: string[] }; habits: Array<{ id: string; result: string }> } }).habits;
    expect(habits.session.id).toBeNull();
    expect(habits.session.filesScope).toBe('tree');
    expect(habits.session.notKnown.join(' ')).toMatch(/tools: no session start/);
    // No session: tool calls and lore are not known, so neither habit is called skipped or followed.
    const byId = Object.fromEntries(habits.habits.map((h) => [h.id, h.result]));
    expect(byId['confidence-on-decisions']).toBeUndefined(); // deleted in 9.0: it tested that a tool was called, not that a confidence was given
    expect(byId['hot-mode-incident']).toBeUndefined(); // deleted in 9.0: a second copy of the lore check
    expect(byId['record-lore-for-significant']).toBe('unknown');
  });
});
