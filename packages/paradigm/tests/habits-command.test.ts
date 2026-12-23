/**
 * `paradigm habits` (#habits-cli): list, status, init, add, edit, remove,
 * enable/disable and check, run against a temp project with an isolated HOME.
 */
import { sessionStateFile } from '../../paradigm-mcp/src/utils/session-state.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { SHELL_TEST_TIMEOUT } from '../src/test-shell-utils.js';
import {
  habitsListCommand,
  habitsStatusCommand,
  habitsInitCommand,
  habitsAddCommand,
  habitsEditCommand,
  habitsRemoveCommand,
  habitsToggleCommand,
  habitsCheckCommand,
} from '../src/commands/habits/index.js';
import { clearHabitsCache, HABIT_CHECK_TYPES } from '../src/core/habits/index.js';
import { SEED_HABITS as seedHabits } from '../src/core/habits/index.js';

let root: string;
let home: string;
let out: string[];
const origCwd = process.cwd();
const origHome = process.env.HOME;
const origUserProfile = process.env.USERPROFILE;

function text(): string {
  return out.join('\n').replace(/\x1b\[[0-9;]*m/g, '');
}

function jsonOut(): any {
  return JSON.parse(out.join('\n'));
}

function habitsFile(): string {
  return path.join(root, '.paradigm', 'habits.yaml');
}

function readConfig(file = habitsFile()): any {
  return yaml.load(fs.readFileSync(file, 'utf8'));
}

/** A host session the Stop hook would name: `started` in the session's machine-home folder, dated in the past, id in the env. Returns its start (ms). */
function startSession(id: string): number {
  const file = sessionStateFile(root, id, 'started');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  const at = Date.now() - 10 * 60 * 1000;
  fs.utimesSync(file, new Date(at), new Date(at));
  process.env.PARADIGM_SESSION_ID = id;
  return fs.statSync(file).mtimeMs;
}

const CUSTOM = {
  id: 'run-the-tests',
  name: 'Run the tests',
  description: 'Call the test tool before stopping',
  category: 'testing',
  trigger: 'on-stop',
  severity: 'block',
  tools: 'run_tests, coverage',
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-habits-')));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-habits-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.chdir(root);
  clearHabitsCache();
  out = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    out.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(origCwd);
  process.env.HOME = origHome;
  if (origUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = origUserProfile;
  process.exitCode = undefined;
  delete process.env.PARADIGM_SESSION_ID;
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

describe('paradigm habits init', () => {
  it('writes habits.yaml with no override (none names a removed habit) and counts every seed habit', async () => {
    await habitsInitCommand({});
    const cfg = readConfig();
    expect(cfg.version).toBe('1.0');
    expect(cfg.habits).toEqual([]);
    expect(cfg.overrides).toEqual({});
    expect(fs.readFileSync(habitsFile(), 'utf8')).not.toMatch(/verify-before-done|check-fragility/);
    expect(text()).toContain(`${seedHabits.length} seed habits are active by default.`);
  });

  it('refuses to overwrite without --force, overwrites with it', async () => {
    fs.mkdirSync(path.dirname(habitsFile()), { recursive: true });
    fs.writeFileSync(habitsFile(), 'version: "1.0"\nhabits: []\n# mine\n');
    await habitsInitCommand({});
    expect(text()).toContain('already exists. Use --force');
    expect(fs.readFileSync(habitsFile(), 'utf8')).toContain('# mine');
    await habitsInitCommand({ force: true });
    expect(fs.readFileSync(habitsFile(), 'utf8')).not.toContain('# mine');
  });
});

describe('paradigm habits list', () => {
  it('--json lists every seed habit when no config exists', async () => {
    await habitsListCommand({ json: true });
    const ids = jsonOut().map((h: any) => h.id).sort();
    expect(ids).toEqual(seedHabits.map((h) => h.id).sort());
  });

  it('filters by trigger and category', async () => {
    await habitsListCommand({ json: true, trigger: 'on-stop', category: 'documentation' });
    const list = jsonOut();
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((h: any) => h.trigger === 'on-stop' && h.category === 'documentation')).toBe(true);
  });

  it('groups by trigger in text mode and names the config source', async () => {
    await habitsListCommand({});
    let t = text();
    expect(t).toMatch(/Habits \(\d+ active, 0 disabled\)/);
    expect(t).toContain('postflight:');
    expect(t).toContain('on-stop:');
    expect(t).toContain('using seed habits only');

    await habitsInitCommand({});
    await habitsToggleCommand('gates-for-routes', 'disable');
    out = [];
    await habitsListCommand({});
    t = text();
    expect(t).toMatch(/Habits \(\d+ active, 1 disabled\)/);
    expect(t).toContain('OFF gates-for-routes');
    expect(t).toContain('Config: .paradigm/habits.yaml');
  });
});

describe('paradigm habits add', () => {
  it('needs habits.yaml first', async () => {
    await habitsAddCommand(CUSTOM);
    expect(text()).toContain("Run 'paradigm habits init' first.");
    expect(fs.existsSync(habitsFile())).toBe(false);
  });

  it('rejects invalid category, trigger, severity and check type without writing', async () => {
    await habitsInitCommand({});
    const before = fs.readFileSync(habitsFile(), 'utf8');
    out = [];
    await habitsAddCommand({ ...CUSTOM, category: 'vibes' });
    await habitsAddCommand({ ...CUSTOM, trigger: 'sometimes' });
    await habitsAddCommand({ ...CUSTOM, severity: 'fatal' });
    await habitsAddCommand({ ...CUSTOM, checkType: 'astrology' });
    const t = text();
    expect(t).toContain('Invalid category: vibes');
    expect(t).toContain('Invalid trigger: sometimes');
    expect(t).toContain('Invalid severity: fatal');
    expect(t).toContain('Invalid check-type: astrology');
    expect(fs.readFileSync(habitsFile(), 'utf8')).toBe(before);
  });

  it('accepts every check type a built-in habit uses (one list shared with the evaluator)', async () => {
    const seedTypes = [...new Set(seedHabits.map((h) => h.check.type))];
    for (const t of seedTypes) expect(HABIT_CHECK_TYPES).toContain(t);
    for (const t of ['commit-message-format', 'flow-coverage', 'context-checked', 'aspect-anchored']) {
      expect(HABIT_CHECK_TYPES).toContain(t);
    }

    await habitsInitCommand({});
    out = [];
    for (const [i, checkType] of HABIT_CHECK_TYPES.entries()) {
      await habitsAddCommand({ ...CUSTOM, id: `custom-check-${i}`, checkType });
    }
    expect(text()).not.toContain('Invalid check-type');
    expect(readConfig().habits.map((h: any) => h.check.type)).toEqual([...HABIT_CHECK_TYPES]);

    out = [];
    await habitsEditCommand('custom-check-0', { checkType: 'aspect-anchored' });
    expect(text()).not.toContain('Invalid check-type');
    expect(readConfig().habits[0].check.type).toBe('aspect-anchored');
  });

  it('adds a tool-called habit with trimmed tools and loads it back', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    const habit = readConfig().habits[0];
    expect(habit).toMatchObject({
      id: 'run-the-tests',
      category: 'testing',
      trigger: 'on-stop',
      severity: 'block',
      enabled: true,
      check: { type: 'tool-called', params: { tools: ['run_tests', 'coverage'] } },
    });
    out = [];
    await habitsListCommand({ json: true });
    expect(jsonOut().some((h: any) => h.id === 'run-the-tests')).toBe(true);
  });

  it('stores patterns for a file-exists habit and defaults severity to advisory', async () => {
    await habitsInitCommand({});
    await habitsAddCommand({
      id: 'has-readme', name: 'README', description: 'd', category: 'documentation',
      trigger: 'postflight', checkType: 'file-exists', patterns: 'README.md, docs/*.md',
    });
    const habit = readConfig().habits[0];
    expect(habit.severity).toBe('advisory');
    expect(habit.check).toEqual({ type: 'file-exists', params: { patterns: ['README.md', 'docs/*.md'] } });
  });

  it('refuses a duplicate id, including a seed id', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    out = [];
    await habitsAddCommand(CUSTOM);
    await habitsAddCommand({ ...CUSTOM, id: 'gates-for-routes' });
    expect(text()).toContain('Habit "run-the-tests" already exists.');
    expect(text()).toContain('Habit "gates-for-routes" already exists.');
    expect(readConfig().habits).toHaveLength(1);
  });

  it('reports an unparseable habits.yaml', async () => {
    fs.mkdirSync(path.dirname(habitsFile()), { recursive: true });
    fs.writeFileSync(habitsFile(), 'habits: [unclosed\n');
    await habitsAddCommand(CUSTOM);
    expect(text()).toContain('Failed to parse habits.yaml:');
  });
});

describe('paradigm habits edit', () => {
  it('rejects invalid enum values and unknown ids', async () => {
    await habitsEditCommand('x', { category: 'nope' });
    await habitsEditCommand('x', { trigger: 'nope' });
    await habitsEditCommand('x', { severity: 'nope' });
    await habitsEditCommand('x', { checkType: 'nope' });
    await habitsEditCommand('no-such-habit', { severity: 'warn' });
    const t = text();
    expect(t).toContain('Invalid category: nope');
    expect(t).toContain('Invalid trigger: nope');
    expect(t).toContain('Invalid severity: nope');
    expect(t).toContain('Invalid check-type: nope');
    expect(t).toContain('Habit not found: no-such-habit');
  });

  it('seed habit: writes a severity/enabled override, creating habits.yaml if needed', async () => {
    await habitsEditCommand('gates-for-routes', { severity: 'block', enabled: 'false' });
    expect(readConfig().overrides['gates-for-routes']).toEqual({ severity: 'block', enabled: false });
    out = [];
    await habitsListCommand({ json: true });
    const h = jsonOut().find((x: any) => x.id === 'gates-for-routes');
    expect(h).toMatchObject({ severity: 'block', enabled: false });
  });

  it('seed habit: refuses other fields and an empty edit', async () => {
    await habitsEditCommand('gates-for-routes', { name: 'Renamed' });
    await habitsEditCommand('gates-for-routes', {});
    expect(text()).toContain('is a seed habit. Only --severity and --enabled can be changed.');
    expect(text()).toContain('No changes specified.');
    expect(fs.existsSync(habitsFile())).toBe(false);
  });

  it('every seed habit the loader ships can be overridden (seed list matches the loader)', async () => {
    for (const seed of seedHabits) {
      await habitsEditCommand(seed.id, { severity: 'warn' });
    }
    expect(text()).not.toContain('Habit not found');
    expect(Object.keys(readConfig().overrides).sort()).toEqual(seedHabits.map((h) => h.id).sort());
  });

  it('custom habit: updates every field in place', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    await habitsEditCommand('run-the-tests', {
      name: 'N', description: 'D', category: 'verification', trigger: 'postflight',
      severity: 'warn', enabled: 'false', checkType: 'tool-called', tools: 'a, b',
    });
    expect(readConfig().habits[0]).toMatchObject({
      name: 'N', description: 'D', category: 'verification', trigger: 'postflight',
      severity: 'warn', enabled: false, check: { type: 'tool-called', params: { tools: ['a', 'b'] } },
    });
    expect(text()).toContain('Updated habit: run-the-tests (project)');
  });

  it('custom habit in the global HOME config is edited there', async () => {
    const globalFile = path.join(home, '.paradigm', 'habits.yaml');
    fs.mkdirSync(path.dirname(globalFile), { recursive: true });
    fs.writeFileSync(globalFile, yaml.dump({
      version: '1.0',
      habits: [{ id: 'global-one', name: 'G', description: 'g', category: 'testing', trigger: 'postflight',
        severity: 'advisory', check: { type: 'tests-exist', params: {} }, enabled: true }],
    }));
    await habitsEditCommand('global-one', { patterns: 'tests/**' });
    expect(readConfig(globalFile).habits[0].check.params.patterns).toEqual(['tests/**']);
    expect(text()).toContain('(global)');
    expect(fs.existsSync(habitsFile())).toBe(false);
  });
});

describe('paradigm habits remove / enable / disable', () => {
  it('remove: unknown id, seed refusal, preview without --yes, removal with it', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    out = [];
    await habitsRemoveCommand('ghost', {});
    await habitsRemoveCommand('gates-for-routes', { yes: true });
    await habitsRemoveCommand('run-the-tests', {});
    let t = text();
    expect(t).toContain('Habit not found: ghost');
    expect(t).toContain('"gates-for-routes" is a seed habit and cannot be removed.');
    expect(t).toContain('Will remove habit: Run the tests (run-the-tests)');
    expect(readConfig().habits).toHaveLength(1);

    await habitsRemoveCommand('run-the-tests', { yes: true });
    expect(readConfig().habits).toEqual([]);
    expect(text()).toContain('Removed habit: run-the-tests');
  });

  it('toggle: seed habits get an enabled override, custom habits flip in place', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    await habitsToggleCommand('gates-for-routes', 'disable');
    await habitsToggleCommand('run-the-tests', 'disable');
    let cfg = readConfig();
    expect(cfg.overrides['gates-for-routes']).toEqual({ enabled: false });
    expect(cfg.habits[0].enabled).toBe(false);

    await habitsToggleCommand('gates-for-routes', 'enable');
    await habitsToggleCommand('run-the-tests', 'enable');
    cfg = readConfig();
    expect(cfg.overrides['gates-for-routes']).toEqual({ enabled: true });
    expect(cfg.habits[0].enabled).toBe(true);

    await habitsToggleCommand('ghost', 'enable');
    expect(text()).toContain('Habit not found: ghost');
  });
});

describe('paradigm habits status', () => {
  it('--json without sentinel data reports habit counts and null practice', async () => {
    await habitsStatusCommand({ json: true });
    const res = jsonOut();
    expect(res.habits.total).toBe(seedHabits.length);
    expect(res.practice).toBeNull();
  });

  it('text mode without practice events says none are recorded', async () => {
    await habitsStatusCommand({});
    const t = text();
    expect(t).toContain(`Total habits: ${seedHabits.length}`);
    expect(t).toContain('No practice events recorded yet.');
  });

  it('reads compliance and per-category rates from the project sentinel store', async () => {
    const { SentinelStorage } = await import('@a-company/sentinel');
    const sentinelDir = path.join(root, '.paradigm', 'sentinel');
    fs.mkdirSync(sentinelDir, { recursive: true });
    const storage = new SentinelStorage(path.join(sentinelDir, 'sentinel.db'));
    await storage.ensureReady();
    const base = { engineer: 'agent', sessionId: 's1', symbolsTouched: [], filesModified: [] };
    storage.recordPracticeEvent({ ...base, habitId: 'a', habitCategory: 'testing', result: 'followed' });
    storage.recordPracticeEvent({ ...base, habitId: 'b', habitCategory: 'testing', result: 'skipped' });
    storage.recordPracticeEvent({ ...base, habitId: 'c', habitCategory: 'discovery', result: 'followed' });
    storage.close();

    await habitsStatusCommand({ json: true, period: 'all' });
    const practice = jsonOut().practice;
    expect(practice).toMatchObject({ total: 3, followed: 2, skipped: 1, partial: 0 });
    expect(practice.byCategory).toEqual([
      { category: 'testing', rate: 50, total: 2 },
      { category: 'discovery', rate: 100, total: 1 },
    ]);

    out = [];
    await habitsStatusCommand({ period: '7d' });
    const t = text();
    expect(t).toContain('Followed: 2 | Skipped: 1 | Partial: 0');
    expect(t).toContain('By Category:');
  });
});

describe('paradigm habits check', () => {
  it('--json evaluates the trigger with the given files and symbols', async () => {
    await habitsCheckCommand({ trigger: 'postflight', json: true, files: 'src/a.ts', symbols: '#a' });
    const res = jsonOut();
    expect(res.trigger).toBe('postflight');
    const postflight = seedHabits.filter((h) => h.trigger === 'postflight').map((h) => h.id).sort();
    expect(res.habits.map((h: any) => h.id).sort()).toEqual(postflight);
    expect(res.evaluation.total).toBe(res.habits.length);
    expect(res.recorded).toBe(0);
    expect(process.exitCode).toBeUndefined();
  });

  it('on-stop with a skipped blocking habit writes .habits-blocking and sets exit code 1', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    startSession('s1'); // a known session with no MCP breadcrumbs: no tool was called
    out = [];
    await habitsCheckCommand({ trigger: 'on-stop', files: 'src/a.ts' });
    const t = text();
    expect(t).toMatch(/BLOCK run-the-tests \[block\]/);
    expect(t).toMatch(/1 blocking violation\(s\)/);
    expect(process.exitCode).toBe(1);
    const marker = path.join(root, '.paradigm', '.habits-blocking');
    expect(fs.readFileSync(marker, 'utf8')).toContain('Run the tests:');

    // Once the habit stops blocking, the next on-stop check clears the marker.
    process.exitCode = undefined;
    await habitsToggleCommand('run-the-tests', 'disable');
    await habitsCheckCommand({ trigger: 'on-stop', files: 'src/a.ts', json: true });
    expect(fs.existsSync(marker)).toBe(false);
    expect(process.exitCode).toBeUndefined();
  });

  it('--record writes one practice event per judged evaluation into the sentinel store; unknown is never recorded', async () => {
    fs.mkdirSync(path.join(root, '.paradigm', 'sentinel'), { recursive: true });
    startSession('s1');
    await habitsCheckCommand({ trigger: 'on-stop', record: true, json: true, files: 'src/a.ts' });
    const res = jsonOut();
    expect(res.recorded).toBe(res.habits.length);
    expect(res.recorded).toBeGreaterThan(0);
    expect(res.evaluation.unknown).toBe(0);

    // Postflight: gates-for-routes reads a task this command does not have.
    out = [];
    await habitsCheckCommand({ trigger: 'postflight', record: true, json: true, files: 'src/a.ts' });
    const post = jsonOut();
    expect(post.habits.find((h: any) => h.id === 'gates-for-routes').result).toBe('unknown');
    expect(post.recorded).toBe(post.habits.filter((h: any) => h.result !== 'unknown').length);
    const total = res.recorded + post.recorded;

    out = [];
    await habitsStatusCommand({ json: true, period: 'all' });
    expect(jsonOut().practice.total).toBe(total);
  });

  it('without a session the tool record is not known: a tool-called block habit reads unknown and does not block', async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    out = [];
    await habitsCheckCommand({ trigger: 'on-stop', files: 'src/a.ts', json: true });
    const res = jsonOut();
    const h = res.habits.find((x: any) => x.id === 'run-the-tests');
    expect(h.result).toBe('unknown');
    expect(res.evaluation.blocksCompletion).toBe(false);
    expect(res.notKnown.join(' ')).toMatch(/tools: no session start/);
    expect(process.exitCode).toBeUndefined();
    expect(fs.existsSync(path.join(root, '.paradigm', '.habits-blocking'))).toBe(false);
  });

  it('with a session: tools come from the breadcrumbs since its start, lore from entries written since', { timeout: SHELL_TEST_TIMEOUT }, async () => {
    await habitsInitCommand({});
    await habitsAddCommand(CUSTOM);
    const started = startSession('s2');
    const crumbs = (list: Array<{ tool: string; at: number }>) =>
      fs.writeFileSync(
        path.join(root, '.paradigm', 'session-breadcrumbs.json'),
        JSON.stringify({ sessionId: 'x', breadcrumbs: list.map((c) => ({ timestamp: c.at, action: 'tool-call', tool: c.tool, summary: '' })) }),
      );
    const files = 'src/a.ts,src/b.ts,src/c.ts';
    const result = async (id: string) => {
      out = [];
      process.exitCode = undefined;
      await habitsCheckCommand({ trigger: 'on-stop', files, json: true });
      return jsonOut().habits.find((x: any) => x.id === id).result;
    };

    // A call from before the session does not count; no lore entry since the start.
    crumbs([{ tool: 'run_tests', at: started - 60_000 }]);
    expect(await result('run-the-tests')).toBe('skipped');
    expect(await result('record-lore-for-significant')).toBe('skipped');

    // The same call inside the session does.
    crumbs([{ tool: 'run_tests', at: started + 1 }]);
    expect(await result('run-the-tests')).toBe('followed');

    // A lore entry written after the start is this session's.
    const day = path.join(root, '.paradigm', 'lore', 'entries', new Date().toISOString().slice(0, 10));
    fs.mkdirSync(day, { recursive: true });
    fs.writeFileSync(path.join(day, 'L-1.yaml'), 'id: L-1\n');
    fs.utimesSync(path.join(day, 'L-1.yaml'), new Date(started + 5000), new Date(started + 5000));
    expect(await result('record-lore-for-significant')).toBe('followed');

    // One written before it is not.
    fs.utimesSync(path.join(day, 'L-1.yaml'), new Date(started - 60_000), new Date(started - 60_000));
    expect(await result('record-lore-for-significant')).toBe('skipped');

    // At the 50-entry cap with nothing older than the session left, "not called" is not known.
    crumbs(Array.from({ length: 50 }, (_, i) => ({ tool: 'paradigm_status', at: started + 10 + i })));
    expect(await result('run-the-tests')).toBe('unknown');
  });

  // ── 9.0 phase 1 closing measurement, finding G ──
  // `paradigm habits check -t on-stop` run from a shell printed three UNKN
  // lines ("not known on this path") as if they were three findings, in a
  // project whose session files were on disk.
  describe('from a shell: the session is identified when it can be, and unknown is said once when it cannot', () => {
    /** A session's files as the hooks leave them, with no id in the environment. */
    function sessionOnDisk(id: string, minutesAgo: number, touched: string[] = []): void {
      const at = new Date(Date.now() - minutesAgo * 60 * 1000);
      for (const [name, body] of [['started', ''], ['touched', touched.map((f) => `${f}\n`).join('')]] as const) {
        const file = sessionStateFile(root, id, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, body);
        fs.utimesSync(file, at, at);
      }
    }
    const THREE = 'src/a.ts,src/b.ts,src/c.ts';

    it('no session id anywhere: one line says so with the reason, the habits that needed it are named once, none is printed as a finding', async () => {
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE });
      const t = text();
      expect(t).toContain('Session: unknown: no session has run in this project (its machine home has no session folder).');
      expect(t).toContain("1 habit that reads this session's tool calls or lore was not judged: record-lore-for-significant");
      expect(t).toContain('--session <id>');
      expect(t).not.toMatch(/UNKN/);
      expect(t).not.toContain('not known on this path');
      expect(t).toContain('Summary: 0 followed, 0 skipped, 0 partial, 1 unknown');
      expect(process.exitCode).toBeUndefined();

      out = [];
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE, json: true });
      expect(jsonOut().session).toEqual({ id: null, source: 'none', reason: 'no session has run in this project (its machine home has no session folder)', filesScope: 'tree' });
    });

    it('one session active here in the last two hours is the session: its facts are used and the habit is judged', async () => {
      sessionOnDisk('3f228714-d9cd-47d8-a3e8-bc10b20bad5d', 10, ['src/a.ts']);
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE });
      const t = text();
      expect(t).toContain('Session: 3f228714-d9cd-47d8-a3e8-bc10b20bad5d (the only session active here in the last two hours)');
      expect(t).toMatch(/SKIP record-lore-for-significant \[warn\]\n\s+3 source files modified, no lore entry/);
      expect(t).toContain('Summary: 0 followed, 1 skipped, 0 partial, 0 unknown');

      out = [];
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE, json: true });
      const res = jsonOut();
      expect(res.session).toEqual({ id: '3f228714-d9cd-47d8-a3e8-bc10b20bad5d', source: 'only-active', filesScope: 'session' });
      expect(res.evaluation.unknown).toBe(0);
    });

    it('two active sessions are not guessed between; --session names one', async () => {
      sessionOnDisk('sess-aaaa', 5);
      sessionOnDisk('sess-bbbb', 30);
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE });
      expect(text()).toContain('Session: unknown: 2 sessions were active in this project in the last two hours, and nothing says which one this is.');
      expect(text()).not.toMatch(/UNKN/);

      out = [];
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE, session: 'sess-bbbb' });
      expect(text()).toContain('Session: sess-bbbb (--session)');
      expect(text()).toMatch(/SKIP record-lore-for-significant/);
    });

    it('a session that ended hours ago is not this one', async () => {
      sessionOnDisk('sess-old1', 5 * 60);
      await habitsCheckCommand({ trigger: 'on-stop', files: THREE, json: true });
      expect(jsonOut().session).toMatchObject({ id: null, source: 'none', reason: 'no session was active in this project in the last two hours' });
    });

    it('a habit that is unknown for another reason keeps its own line', async () => {
      await habitsCheckCommand({ trigger: 'postflight', files: 'src/routes/x.ts' });
      const t = text();
      expect(t).toMatch(/UNKN gates-for-routes \[warn\]\n\s+Whether this change adds routes was not supplied/);
      // no postflight seed habit reads the session's tool calls since agent-coverage-validated was removed (9.0)
      expect(t).not.toContain('habit that reads this session');
      expect(t).not.toContain('agent-coverage-validated');
    });
  });

  it('flags a portal.yaml with routes to the gates habit', async () => {
    fs.writeFileSync(path.join(root, 'portal.yaml'), 'routes:\n  "GET /x": [authenticated]\n');
    await habitsCheckCommand({ trigger: 'postflight', json: true, files: 'src/routes/x.ts' });
    const gates = jsonOut().habits.find((h: any) => h.id === 'gates-for-routes');
    expect(gates).toBeDefined();
  });
});
