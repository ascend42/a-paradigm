// @keeps guards that a block habit can block and that a check whose input was not supplied answers unknown, never a constant (inventory H20, H21)
// #habits-loader: one seed list, a `block` habit that can block, and `unknown`
// for every check whose input was not supplied (9.0 slice 1.5; inventory section 4).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import {
  SEED_HABITS,
  REMOVED_SEED_HABIT_IDS,
  HABIT_CHECK_TYPES,
  loadHabits,
  invalidateHabitsCache,
  evaluateHabits,
  buildEvaluationContext,
  blockingEvaluations,
  makeGitLineProbe,
  matchesPattern,
  validateHabitDefinition,
  isSeedHabit,
  type HabitDefinition,
  type HabitCheckType,
  type HabitTrigger,
  type HabitSeverity,
} from './habits-loader.js';

function habit(type: HabitCheckType, params: HabitDefinition['check']['params'] = {}, over: Partial<HabitDefinition> = {}): HabitDefinition {
  return {
    id: `h-${type}`,
    name: `H ${type}`,
    description: 'd',
    category: 'verification',
    trigger: 'on-stop' as HabitTrigger,
    severity: 'block' as HabitSeverity,
    check: { type, params },
    enabled: true,
    ...over,
  };
}

function run(h: HabitDefinition, ctx: Parameters<typeof buildEvaluationContext>[0]) {
  const res = evaluateHabits([h], h.trigger, buildEvaluationContext(ctx));
  return { result: res.evaluations[0].result, reason: res.evaluations[0].reason, blocks: res.blocksCompletion, summary: res.summary };
}

const VERSION_LINE = '^\\s*"version"\\s*:';

describe('one seed list', () => {
  it('holds the two habits section H keeps, and none it removes', () => {
    expect(SEED_HABITS.map((h) => h.id).sort()).toEqual([
      'gates-for-routes',
      'record-lore-for-significant',
    ]);
    // 9.0 phase 1 closing measurement: a second copy of the lore check under an incident's name, and a
    // habit that asked for a confidence score and tested that a tool (by its pre-7.13 name) was called.
    expect(REMOVED_SEED_HABIT_IDS).toContain('hot-mode-incident');
    expect(REMOVED_SEED_HABIT_IDS).toContain('confidence-on-decisions');
    // 9.0 phase 5: its check named the removed nominations tool and a pre-7.13 name, so it could never read followed.
    expect(REMOVED_SEED_HABIT_IDS).toContain('agent-coverage-validated');
    expect(JSON.stringify(SEED_HABITS)).not.toMatch(/paradigm_ambient_nominations|paradigm_agent_list/);
    // no seed habit names a tool by its pre-7.13 `paradigm_<family>_<op>` name
    expect(JSON.stringify(SEED_HABITS)).not.toMatch(/paradigm_lore_record/);
    // one lore check, not two under different names
    expect(SEED_HABITS.filter((h) => h.check.type === 'lore-recorded').map((h) => h.id)).toEqual(['record-lore-for-significant']);
    for (const id of REMOVED_SEED_HABIT_IDS) expect(isSeedHabit(id)).toBe(false);
    for (const h of SEED_HABITS) expect(validateHabitDefinition(h).errors).toEqual([]);
  });

  it('the CLI has no second copy: the old JSON is gone and the CLI loader imports this list', () => {
    const repo = path.resolve(__dirname, '..', '..', '..', '..');
    expect(fs.existsSync(path.join(repo, 'packages/paradigm/src/core/habits/seed-habits.json'))).toBe(false);
    const cliLoader = fs.readFileSync(path.join(repo, 'packages/paradigm/src/core/habits/loader.ts'), 'utf8');
    expect(cliLoader).toMatch(/import \{ SEED_HABITS \} from '.*paradigm-mcp\/src\/utils\/habits-loader\.js'/);
    expect(cliLoader).not.toMatch(/seed-habits\.json'/);
  });

  it('an override that names a removed habit is ignored', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'habits-removed-'));
    fs.mkdirSync(path.join(root, '.paradigm'), { recursive: true });
    fs.writeFileSync(path.join(root, '.paradigm', 'habits.yaml'), "version: '1.0'\nhabits: []\noverrides:\n  verify-before-done:\n    severity: block\n");
    invalidateHabitsCache(root);
    expect(loadHabits(root).map((h) => h.id).sort()).toEqual(SEED_HABITS.map((h) => h.id).sort());
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe('a block habit can block (inventory H20, H21)', () => {
  it('file-modified on-stop with severity block: a miss is skipped and blocks (it was `partial`, which never blocks)', () => {
    const h = habit('file-modified', { patterns: ['plugin.json'] });
    const miss = run(h, { filesModified: ['src/a.ts'] });
    expect(miss.result).toBe('skipped');
    expect(miss.blocks).toBe(true);
    expect(miss.summary.blockingViolations).toBe(1);
    expect(run(h, { filesModified: ['x/plugin.json'] }).result).toBe('followed');
  });

  it('`when` makes the precondition real: no change to the watched line, the habit does not apply', () => {
    const h = habit('file-modified', {
      when: { patterns: ['packages/paradigm/package.json'], linePattern: VERSION_LINE },
      patterns: ['plugins/paradigm/.claude-plugin/plugin.json'],
      linePattern: VERSION_LINE,
    });
    const versionChangedIn = (files: string[]) => (file: string) => files.includes(file);

    // package.json changed, but not its version line
    const other = run(h, { filesModified: ['packages/paradigm/package.json'], lineChanged: versionChangedIn([]) });
    expect(other.result).toBe('followed');
    expect(other.reason).toMatch(/Not applicable/);

    // version changed, plugin.json untouched: violated
    const violated = run(h, { filesModified: ['packages/paradigm/package.json'], lineChanged: versionChangedIn(['packages/paradigm/package.json']) });
    expect(violated.result).toBe('skipped');
    expect(violated.blocks).toBe(true);
    expect(violated.reason).toContain('packages/paradigm/package.json changed on a matching line');

    // version changed, plugin.json changed on another line only: still violated
    const half = run(h, {
      filesModified: ['packages/paradigm/package.json', 'plugins/paradigm/.claude-plugin/plugin.json'],
      lineChanged: versionChangedIn(['packages/paradigm/package.json']),
    });
    expect(half.result).toBe('skipped');

    // both version lines changed
    const both = ['packages/paradigm/package.json', 'plugins/paradigm/.claude-plugin/plugin.json'];
    expect(run(h, { filesModified: both, lineChanged: versionChangedIn(both) }).result).toBe('followed');

    // the diff cannot be read: unknown, never a block
    const blind = run(h, { filesModified: ['packages/paradigm/package.json'] });
    expect(blind.result).toBe('unknown');
    expect(blind.blocks).toBe(false);
  });

  it('unknown and partial never block; blockingEvaluations is the one rule', () => {
    const evals = evaluateHabits(
      [habit('tool-called', { tools: ['paradigm_ripple'] }), habit('file-modified', { patterns: ['x.json'] }, { id: 'h2' })],
      'on-stop',
      buildEvaluationContext({ filesModified: ['src/a.ts'] }),
    );
    expect(evals.evaluations.map((e) => e.result)).toEqual(['unknown', 'skipped']);
    expect(blockingEvaluations(evals.evaluations).map((e) => e.habit.id)).toEqual(['h2']);
    expect(evals.summary).toMatchObject({ unknown: 1, skipped: 1, blockingViolations: 1 });
  });

  it('validation rejects a bad `when` or line pattern', () => {
    const bad = (params: HabitDefinition['check']['params']) => validateHabitDefinition(habit('file-modified', params)).valid;
    expect(bad({ patterns: ['a'], linePattern: '(' })).toBe(false);
    expect(bad({ patterns: ['a'], when: { patterns: [] } })).toBe(false);
    expect(bad({ patterns: ['a'], when: { patterns: ['b'], linePattern: '[' } })).toBe(false);
    expect(bad({ patterns: ['a'], when: { patterns: ['b'], linePattern: VERSION_LINE }, linePattern: VERSION_LINE })).toBe(true);
  });
});

describe('a check whose input was not supplied answers unknown, never a constant', () => {
  const files = ['src/a.ts', 'src/b.ts', 'src/c.ts'];

  it('tool-called: no record is unknown; a complete record decides; a capped record can only confirm', () => {
    const h = habit('tool-called', { tools: ['paradigm_lore_record'] });
    expect(run(h, { filesModified: files }).result).toBe('unknown');
    expect(run(h, { filesModified: files, toolsCalled: [] }).result).toBe('skipped');
    expect(run(h, { filesModified: files, toolsCalled: ['paradigm_lore_record'] }).result).toBe('followed');
    expect(run(h, { filesModified: files, toolsCalled: [], toolsCalledComplete: false }).result).toBe('unknown');
    expect(run(h, { filesModified: files, toolsCalled: ['paradigm_lore_record'], toolsCalledComplete: false }).result).toBe('followed');
    expect(run(h, { filesModified: [] }).result).toBe('followed'); // nothing modified: not applicable
  });

  it('lore-recorded: unknown without a lore fact, skipped only when lore is known absent', () => {
    const h = habit('lore-recorded');
    expect(run(h, { filesModified: files }).result).toBe('unknown');
    expect(run(h, { filesModified: files, loreRecorded: false }).result).toBe('skipped');
    expect(run(h, { filesModified: files, loreRecorded: true }).result).toBe('followed');
    expect(run(h, { filesModified: files, toolsCalled: ['paradigm_lore_record'] }).result).toBe('followed');
    expect(run(h, { filesModified: ['src/a.ts'] }).result).toBe('followed');
  });

  it('gates-declared, commit-message-format, flow-coverage, aspect-anchored, symbols-registered, git-clean', () => {
    expect(run(habit('gates-declared'), { filesModified: files }).result).toBe('unknown');
    expect(run(habit('gates-declared'), { filesModified: files, taskAddsRoutes: false }).result).toBe('followed');
    expect(run(habit('gates-declared'), { filesModified: files, taskAddsRoutes: true, toolsCalled: [] }).result).toBe('skipped');
    expect(run(habit('gates-declared'), { filesModified: files, taskAddsRoutes: true }).result).toBe('unknown');

    const msg = habit('commit-message-format', { messagePatterns: ['^feat\\('] }, { trigger: 'on-commit' });
    expect(run(msg, { filesModified: files }).result).toBe('unknown');
    expect(run(msg, { filesModified: files, commitMessage: 'feat(#a): x' }).result).toBe('followed');
    expect(run(msg, { filesModified: files, commitMessage: 'wip' }).result).toBe('skipped');

    const three = ['#a', '#b', '#c'];
    expect(run(habit('flow-coverage'), { filesModified: files }).result).toBe('unknown');
    expect(run(habit('flow-coverage'), { filesModified: files, symbolsTouched: three, toolsCalled: [] }).result).toBe('unknown');
    expect(run(habit('flow-coverage'), { filesModified: files, symbolsTouched: three, hasFlowCoverage: false }).result).toBe('skipped');
    expect(run(habit('flow-coverage'), { filesModified: files, symbolsTouched: three, hasFlowCoverage: true }).result).toBe('followed');
    expect(run(habit('flow-coverage'), { filesModified: files, symbolsTouched: ['#a'] }).result).toBe('followed');

    expect(run(habit('aspect-anchored'), { filesModified: files }).result).toBe('unknown');
    expect(run(habit('aspect-anchored'), { filesModified: files, symbolsTouched: ['~pii'] }).result).toBe('unknown');
    expect(run(habit('aspect-anchored'), { filesModified: files, symbolsTouched: ['~pii'], aspectAnchorsValid: false }).result).toBe('skipped');
    expect(run(habit('aspect-anchored'), { filesModified: files, symbolsTouched: ['~pii'], aspectAnchorsValid: true }).result).toBe('followed');

    expect(run(habit('symbols-registered'), { filesModified: files }).result).toBe('unknown');
    expect(run(habit('symbols-registered'), { filesModified: files, symbolsTouched: ['#a'], toolsCalled: [] }).result).toBe('partial');

    expect(run(habit('git-clean'), { filesModified: files, gitClean: false }).result).toBe('unknown'); // on-stop: cannot be asked
    const post = habit('git-clean', {}, { trigger: 'postflight' });
    expect(run(post, { filesModified: files }).result).toBe('unknown');
    expect(run(post, { filesModified: files, gitClean: false }).result).toBe('skipped');
    expect(run(post, { filesModified: files, gitClean: true }).result).toBe('followed');
  });

  it('file-exists reads its patterns (it used to pass on any .paradigm/ path)', () => {
    const h = habit('file-exists', { patterns: ['**/.purpose'] });
    expect(run(h, { filesModified: ['src/a.ts', '.paradigm/events/stream.jsonl'] }).result).toBe('skipped');
    expect(run(h, { filesModified: ['src/a.ts', 'src/.purpose'] }).result).toBe('followed');
  });

  it('every check type has a path to more than one answer: none is a constant', () => {
    // The table above covers each type; this guards a type added without one.
    expect([...HABIT_CHECK_TYPES].sort()).toEqual([
      'aspect-anchored', 'commit-message-format', 'context-checked', 'file-exists', 'file-modified', 'flow-coverage',
      'gates-declared', 'git-clean', 'lore-recorded', 'symbols-registered', 'tests-exist', 'tool-called',
    ]);
    const ctxChecked = habit('context-checked');
    expect(run(ctxChecked, { filesModified: files }).result).toBe('unknown');
    expect(run(ctxChecked, { filesModified: files, toolsCalled: [] }).result).toBe('skipped');
    expect(run(ctxChecked, { filesModified: files, toolsCalled: ['paradigm_session_health'] }).result).toBe('followed');
    expect(run(habit('tests-exist'), { filesModified: files }).result).toBe('partial');
    expect(run(habit('tests-exist'), { filesModified: [...files, 'src/a.test.ts'] }).result).toBe('followed');
  });
});

describe('matchesPattern', () => {
  it('a plain pattern is contains-or-basename; a starred one is a whole-path glob', () => {
    expect(matchesPattern('packages/paradigm/package.json', 'package.json')).toBe(true);
    expect(matchesPattern('packages/paradigm-mcp/package.json', 'packages/paradigm/package.json')).toBe(false);
    expect(matchesPattern('packages/paradigm-mcp/package.json', 'packages/*/package.json')).toBe(true);
    expect(matchesPattern('packages/a/b/package.json', 'packages/*/package.json')).toBe(false);
    expect(matchesPattern('package.json', 'packages/*/package.json')).toBe(false);
    expect(matchesPattern('a/b/.purpose', '**/.purpose')).toBe(true);
    expect(matchesPattern('.purpose', '**/.purpose')).toBe(true);
    expect(matchesPattern('a\\b\\x.test.ts', '**/*.test.*')).toBe(true);
  });
});

describe('makeGitLineProbe: the real diff', () => {
  let root: string;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'habits-probe-'));
    git('init', '-q');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    git('config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(root, 'package.json'), '{\n  "name": "x",\n  "version": "1.0.0",\n  "license": "MIT"\n}\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'init');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('answers by line: a changed version line, another changed line, an untracked file, no repository', () => {
    expect(makeGitLineProbe(root)('package.json', VERSION_LINE)).toBe(false); // unchanged

    fs.writeFileSync(path.join(root, 'package.json'), '{\n  "name": "x",\n  "version": "1.0.0",\n  "license": "ISC"\n}\n');
    expect(makeGitLineProbe(root)('package.json', VERSION_LINE)).toBe(false);

    fs.writeFileSync(path.join(root, 'package.json'), '{\n  "name": "x",\n  "version": "1.0.1",\n  "license": "MIT"\n}\n');
    expect(makeGitLineProbe(root)('package.json', VERSION_LINE)).toBe(true);

    fs.writeFileSync(path.join(root, 'new.json'), '{\n  "version": "0.1.0"\n}\n');
    expect(makeGitLineProbe(root)('new.json', VERSION_LINE)).toBe(true);
    expect(makeGitLineProbe(root)('package.json', '(')).toBeUndefined();

    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'habits-probe-nogit-'));
    fs.writeFileSync(path.join(bare, 'package.json'), '{ "version": "1" }\n');
    expect(makeGitLineProbe(bare)('package.json', VERSION_LINE)).toBeUndefined();
    fs.rmSync(bare, { recursive: true, force: true });
  });
});

describe("a file-modified habit with no `when` is not triggered by Paradigm's own files", () => {
  // The shape of a project's changelog-updated habit: a block habit that needs CHANGELOG.md to change.
  const changelog = habit('file-modified', { patterns: ['CHANGELOG.md'] }, { id: 'changelog-updated', name: 'Changelog updated' });

  it('a change to only installed hook scripts and .paradigm/ or .warpline/ data is not triggered: nothing blocks', () => {
    const r = run(changelog, {
      filesModified: ['.claude/hooks/paradigm-stop.sh', '.cursor/hooks/paradigm-postwrite.sh', '.paradigm/events/stream.jsonl', '.warpline/ledger.json'],
    });
    expect(r.result).toBe('followed');
    expect(r.reason).toMatch(/Not applicable: only Paradigm's own files changed/);
    expect(r.blocks).toBe(false);
  });

  it('the same Paradigm files plus one source file blocks, because the project changed', () => {
    const r = run(changelog, {
      filesModified: ['.claude/hooks/paradigm-stop.sh', '.paradigm/events/stream.jsonl', 'src/cart.ts'],
    });
    expect(r.result).toBe('skipped');
    expect(r.blocks).toBe(true);
  });

  it("a user's own script in .cursor/hooks is not Paradigm's and blocks", () => {
    const r = run(changelog, { filesModified: ['.cursor/hooks/my-lint.sh'] });
    expect(r.result).toBe('skipped');
    expect(r.blocks).toBe(true);
  });

  it('a user script named like a Paradigm hook in .claude/hooks (not paradigm-*) blocks too', () => {
    const r = run(changelog, { filesModified: ['.claude/hooks/lint.sh'] });
    expect(r.blocks).toBe(true);
  });

  it('CHANGELOG.md changed, alone or with Paradigm files, is satisfied: nothing blocks', () => {
    const alone = run(changelog, { filesModified: ['CHANGELOG.md'] });
    expect(alone.result).toBe('followed');
    expect(alone.blocks).toBe(false);
    const withParadigm = run(changelog, { filesModified: ['.paradigm/events/stream.jsonl', 'CHANGELOG.md'] });
    expect(withParadigm.result).toBe('followed');
    expect(withParadigm.blocks).toBe(false);
  });

  it('a habit with `when` is unchanged: a watched Paradigm file that changed without the pattern still blocks', () => {
    const withWhen = habit(
      'file-modified',
      { when: { patterns: ['.paradigm/'] }, patterns: ['CHANGELOG.md'] },
      { id: 'changelog-when', name: 'Changelog when Paradigm data changed' },
    );
    const r = run(withWhen, { filesModified: ['.paradigm/events/stream.jsonl'] });
    expect(r.result).toBe('skipped');
    expect(r.blocks).toBe(true);
  });

  it('a folder merely named like x.paradigm/ or x.warpline/ is not excluded: it blocks', () => {
    expect(run(changelog, { filesModified: ['x.paradigm/notes.md'] }).blocks).toBe(true);
    expect(run(changelog, { filesModified: ['docs/x.warpline/a.txt'] }).blocks).toBe(true);
  });
});
