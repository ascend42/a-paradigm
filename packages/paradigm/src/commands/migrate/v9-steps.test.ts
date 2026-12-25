// @covers #migrate-v9-steps:round-trip seen file
/**
 * The Paradigm 9.0 migration steps on a previous-release fixture: a project
 * and a home in the 8.5 shape. For each: a dry run that writes nothing and
 * says what would change, apply (with a backup of every file it replaces or
 * removes), a second apply that changes nothing, and 8.5-shaped readers still
 * loading the migrated home. Then the hostile fixtures: a symlinked
 * `.paradigm`, a 5 MB notebook entry, an agent file with YAML anchors and an
 * alias bomb, a protocol naming `../../`.
 *
 * HOME is a temp folder (vitest.setup.ts sandboxes it; this file points it at
 * its own fixture and asserts it never resolves the developer's real home).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { migrateRoot } from './runner.js';
import { migrateCommand } from './index.js';
import { bundledTierOf, cutHabitItems, judgeAgentFile, judgeProtocol, removedSeedState, resetV9StepCaches, v9Steps, V9_CONFIG_BLOCK } from './v9-steps.js';
import { atomicWrite, backupOnce, boundedPath, countNodes, loadYamlData, paradigmDirProblem, readDataFile, YAML_NODE_MAX } from './safe-fs.js';
import { readRoleDefinition } from '../../../../paradigm-mcp/src/utils/agent-definition.js';
import { hasTrigger } from '../../../../paradigm-mcp/src/utils/note-triggers.js';
import { REMOVED_SEED_HABIT_IDS } from '../../../../paradigm-mcp/src/utils/habits-loader.js';
import removedSeedHabits from './removed-seed-habits.json' with { type: 'json' };

let base: string;
let root: string;
let home: string;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
const REAL_HOME = process.env.PARADIGM_TEST_REAL_HOME ?? '';

const w = (dir: string, rel: string, text: string): void => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const read = (dir: string, rel: string): string => fs.readFileSync(path.join(dir, rel), 'utf8');
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      const rel = path.relative(dir, p);
      if (rel === path.join('.git', 'index')) continue;
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) out[rel] = `link:${fs.readlinkSync(p)}`;
      else if (st.isDirectory()) { out[`${rel}/`] = 'dir'; walk(p); }
      else out[rel] = createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

// ─── The 8.5 shape ──────────────────────────────────────────────────

/** A default-roster profile as 8.5 shipped it (the fields, not the full prose). */
const agent85 = (id: string, nickname: string): string => `id: ${id}
nickname: ${nickname}
role: ${id[0].toUpperCase()}${id.slice(1)} agent
description: >-
  The 8.5 description of the ${id}, several sentences long.
version: 1.0.0
personality:
  style: rapid
  risk: balanced
  verbosity: concise
behaviors:
  implementation-first: >-
    Follow specs exactly. Never invent requirements.
  build-verify: Always build after changes.
attention:
  symbols: ['#*-impl']
  paths: ['src/**']
  threshold: 0.75
collaboration:
  stance: supportive
transferable:
  - pattern: read-before-write
    description: Read the file first
    successRate: 1
    sessions: 0
expertise:
  - symbol: '#cart'
    confidence: 0.9
    sessions: 0
    lastTouch: '2026-03-24T09:00:00.000Z'
contexts: {}
created: '2026-03-20T22:21:05.717Z'
updated: '2026-03-24T12:00:00.000Z'
benched: false
`;

const note85 = (id: string, context: string, snippet: string, extra = ''): string => `id: ${id}
context: ${context}
snippet: |
  ${snippet}
provenance:
  source: manual
  createdBy: builder
appliedCount: 4
appliedAndBrokeCount: 1
lastAppliedAt: '2026-11-01T00:00:00.000Z'
confidence: 0.8
concepts: [vitest, testing]
tags: [testing]
created: '2026-10-01T00:00:00.000Z'
updated: '2026-10-02T00:00:00.000Z'
${extra}`;

const seedCopy = `  - id: explore-before-implement
    name: Explore Before Implementing
    description: Call ripple/navigate/search before modifying existing symbols to understand impact
    category: discovery
    trigger: preflight
    severity: advisory
    check:
      type: tool-called
      params:
        tools: [paradigm_ripple, paradigm_navigate]
    enabled: true
`;
const habitsYaml85 = `version: '1.0'
# my habits, with a comment that must survive
habits:
${seedCopy}  # mine
  - id: my-own-habit
    name: My Own Habit
    description: Something I care about
    category: verification
    trigger: on-stop
    severity: block
    check:
      type: file-modified
      params:
        patterns: ['CHANGELOG.md']
    enabled: true
  - id: ripple-before-modify
    name: Ripple Before Modifying (my wording)
    description: I rewrote this one
    category: discovery
    trigger: preflight
    severity: warn
    check:
      type: tool-called
      params:
        tools: [paradigm_ripple]
    enabled: true
overrides:
  verify-before-done:
    enabled: false
`;

function makeHome(dir: string): void {
  w(dir, '.paradigm/agents/builder.agent', agent85('builder', 'Kit'));
  w(dir, '.paradigm/agents/tester.agent', agent85('tester', 'Tess'));
  // a profile a person wrote for a default id: none of the shipped fields
  w(dir, '.paradigm/agents/reviewer.agent', 'id: reviewer\nrole: My own reviewer\ndescription: I wrote this one.\nversion: 0.1.0\n');
  // shipped, and not one of the six: loses the 8.x fields, gains its tier, and is benched (never deleted)
  w(dir, '.paradigm/agents/advocate.agent', agent85('advocate', 'Jinx').replace('benched: false\n', ''));
  // an agent Paradigm does not ship: a person's own, never touched
  w(dir, '.paradigm/agents/my-own.agent', agent85('my-own', 'Mine'));
  w(dir, '.paradigm/notebooks/builder/nb-builder-vitest.yaml', note85('nb-builder-vitest', 'Writing vitest tests for a CLI', 'Use vi.spyOn for stdout.'));
  w(dir, '.paradigm/notebooks/builder/nb-builder-founder.yaml', note85('nb-builder-founder', 'Styling a react component with tailwind css', 'FOUNDER TEXT: never rewrite me.').replace('source: manual', 'source: founder'));
  w(dir, '.paradigm/notebooks/builder/nb-builder-external.yaml', note85('nb-builder-external', 'A candidate about sql migrations', 'Staged, not promoted.').replace('source: manual', 'source: external'));
  w(dir, '.paradigm/notebooks/builder/nb-builder-vague.yaml', note85('nb-builder-vague', 'Something about being careful', 'Be careful.').replace('concepts: [vitest, testing]', 'concepts: [care]').replace('tags: [testing]', 'tags: []'));
  w(dir, '.paradigm/notebooks/advocate/nb-advocate-risk.yaml', note85('nb-advocate-risk', 'Writing vitest tests', 'Not a roster agent.'));
  w(dir, '.paradigm/habits.yaml', habitsYaml85);
  // a `.habit` file holding the shipped text of a seed 9.0 removed
  w(dir, '.paradigm/habits/university-onboarded.habit', yaml.dump({ id: 'university-onboarded', ...(removedSeedHabits as Record<string, object[]>)['university-onboarded'][0] }));
  w(dir, '.paradigm/habits/mem-stub.habit', 'id: mem-stub\nname: A disabled stub\ndescription: mine, disabled\ncategory: verification\ntrigger: on-stop\nseverity: advisory\ncheck:\n  type: file-modified\n  params:\n    patterns: [x]\nenabled: false\n');
}

function makeProject(dir: string): void {
  w(dir, '.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\ndiscipline: auto\n# a comment of mine\nlearning:\n  visibility: private\n');
  w(dir, '.purpose', 'version: "2.0"\ncomponents:\n  cart:\n    description: The cart.\n    path: src/cart.ts\nflows:\n  checkout:\n    description: A person pays.\n    steps: ["#cart"]\n');
  w(dir, 'src/cart.ts', 'export const cart = 1;\n');
  w(dir, 'src/orders.ts', 'export const orders = 1;\n');
  w(dir, 'CLAUDE.md', '# fixture\n\nMy own notes.\n');
  w(dir, '.paradigm/agents/builder.agent', agent85('builder', 'Kit'));
  w(dir, '.paradigm/notebooks/builder/nb-builder-cart.yaml', note85('nb-builder-cart', 'Changing the cart', 'Read src/cart.ts before you change the totals.'));
  w(dir, '.paradigm/notebooks/tester/nb-tester-symbol.yaml', note85('nb-tester-symbol', 'Testing the cart', 'The #cart component rounds half up.').replace('concepts: [vitest, testing]', 'concepts: [rounding]'));
  w(dir, '.paradigm/habits.yaml', `version: '1.0'\nhabits:\n${seedCopy}`);
  w(dir, '.paradigm/graduation.yaml', 'graduated: []\n');
  w(dir, '.paradigm/protocols/add-cart-rule.protocol', 'id: P-add-cart-rule\nname: Add a cart rule\ndescription: How a pricing rule is added\ntrigger: [cart rule]\nsymbols: []\nexemplar: src/cart.ts\nsteps:\n  - action: modify\n    target: src/cart.ts\n    notes: Add the rule beside the others.\n  - action: verify\n    notes: Run the cart tests.\nstatus: active\n');
  w(dir, '.paradigm/protocols/add-widget.protocol', 'id: P-add-widget\nname: Add a widget\ndescription: Names nothing that exists\ntrigger: [widget]\nsteps:\n  - action: create\n    target: src/widgets/{name}.ts\n    notes: New file.\nstatus: active\n');
  w(dir, '.paradigm/protocols/old-way.protocol', 'id: P-old-way\nname: The old way\ndescription: Broken since the rewrite\ntrigger: [old]\nexemplar: src/orders.ts\nsteps:\n  - action: modify\n    target: src/orders.ts\nstatus: broken\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'an 8.5 project');
}

// ─── 8.5-shaped readers (what the previous release does with a home file) ──

/**
 * agent-loader.ts on main: yaml.load, `transferable[].pattern` becomes `id`;
 * the enrichment reads `(profile.expertise || [])` and prints each entry's
 * `e.confidence.toFixed(2)`, and `(profile.transferable || [])` with
 * `p.successRate`. A missing block reads as empty; an entry without its
 * number throws.
 */
function load85Agent(dir: string, id: string): Record<string, unknown> {
  const raw = yaml.load(read(dir, `.paradigm/agents/${id}.agent`)) as Record<string, unknown>;
  if (Array.isArray(raw.transferable)) for (const t of raw.transferable as Array<Record<string, unknown>>) { if (t.id == null && t.pattern != null) t.id = t.pattern; delete t.pattern; }
  const top = ((raw.expertise as Array<{ symbol: string; confidence: number }> | undefined) || []).map((e) => `${e.symbol} ${e.confidence.toFixed(2)}`);
  const patterns = ((raw.transferable as Array<{ id: string; successRate: number }> | undefined) || []).filter((p) => p.successRate >= 0.7);
  expect(top.length + patterns.length).toBeGreaterThanOrEqual(0);
  return raw;
}
/** notebook-loader.ts on main: every `nb-*.yaml` whose YAML has an `id`. */
function load85Notes(dir: string, agent: string): Array<Record<string, unknown>> {
  const d = path.join(dir, '.paradigm', 'notebooks', agent);
  return fs.readdirSync(d).filter((f) => f.startsWith('nb-') && f.endsWith('.yaml')).sort().map((f) => yaml.load(fs.readFileSync(path.join(d, f), 'utf8')) as Record<string, unknown>).filter((e) => e?.id);
}
/** habits-loader.ts on main: `habits` and `overrides` of habits.yaml, and every `.habit` with an id and a name. */
function load85Habits(dir: string): { ids: string[]; overrides: Record<string, unknown>; files: string[] } {
  const doc = yaml.load(read(dir, '.paradigm/habits.yaml')) as { habits?: Array<{ id: string }>; overrides?: Record<string, unknown> };
  const d = path.join(dir, '.paradigm', 'habits');
  const files = fs.readdirSync(d).filter((f) => f.endsWith('.habit')).map((f) => yaml.load(fs.readFileSync(path.join(d, f), 'utf8')) as { id?: string; name?: string }).filter((h) => h?.id && h?.name).map((h) => String(h.id));
  return { ids: (doc.habits ?? []).map((h) => h.id), overrides: doc.overrides ?? {}, files };
}

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-v9-')));
  root = path.join(base, 'project');
  home = path.join(base, 'home');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  resetV9StepCaches();
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

describe('the sandbox', () => {
  it('never resolves the real home', () => {
    expect(os.homedir()).toBe(home);
    expect(REAL_HOME).not.toBe('');
    expect(os.homedir()).not.toBe(REAL_HOME);
    expect(process.env.PARADIGM_LEARNING_HOME).toBeTruthy();
    expect(String(process.env.PARADIGM_LEARNING_HOME).startsWith(REAL_HOME + path.sep + '.paradigm')).toBe(false);
  });
});

describe('the fixture home, 8.5 shape (paradigm migrate --home)', () => {
  beforeEach(() => makeHome(home));

  it('a dry run writes nothing and says, file by file, what would change', async () => {
    const before = treeHash(home);
    const { report } = await migrateRoot(home, { scope: 'home', dryRun: true });
    expect(treeHash(home)).toEqual(before);
    expect(report.steps.map((s) => [s.id, s.status])).toEqual([['v9-home-agents', 'would-apply'], ['v9-home-habits', 'would-apply']]);
    const details = Object.fromEntries(report.steps.map((s) => [s.id, s.details ?? []]));
    // agents: one line per kind of change, with a count and three examples; the file-by-file list is --verbose only
    expect(details['v9-home-agents']).toEqual(expect.arrayContaining([
      '1 shipped agent off the default roster: remove personality, expertise, transferable, contexts, behaviors; add tier, benched: true; e.g. advocate',
      '2 default profiles: remove personality, expertise, transferable, contexts, behaviors; add tier; add the 9.0 definition fields; replace description, version; e.g. builder, tester',
      '.paradigm/agents: 1 profile Paradigm does not ship (your own) not touched',
      'Left: .paradigm/agents/reviewer.agent (written by hand)',
    ]));
    // notebooks: ids and triggers, never a note's text
    // a user-home note takes no keyword medium: the founder note (words say rendered) stays untriggered and is counted
    // the step is not pending (nothing to change), so the runner does not list it: its details come from its check
    const nb = (await v9Steps.find((x) => x.id === 'v9-home-notebooks')!.check(home)).details ?? [];
    expect(nb[0]).toBe('4 notes of the default roster read; 0 already triggered; 1 external or retired (not touched); 3 with no derivable trigger (left untriggered); 1 of those had keyword words only, which a user-home note does not take');
    expect(nb.join('\n')).not.toContain('nb-builder-founder.yaml: add trigger');
    // the step ends with the one line that says how to give a note a trigger
    expect(nb.at(-1)).toBe('Untriggered notes stay as they are. To give one a trigger, run `paradigm notebook trigger <agent> <id> --trigger <kind:value>`; to see the triggers that could be derived where a note\'s paths resolve, run `paradigm notebook triggers --propose` in a project');
    // --verbose keeps the file-by-file list after the grouped lines
    const verbose = (await migrateRoot(home, { scope: 'home', dryRun: true, verbose: true })).report;
    expect(verbose.steps.find((x) => x.id === 'v9-home-agents')?.details).toEqual(expect.arrayContaining([
      expect.stringMatching(/^\.paradigm\/agents\/builder\.agent: remove personality \(3 entries\)/),
    ]));
    expect(details['v9-home-agents']?.some((d) => /^\.paradigm\/agents\/builder\.agent:/.test(d))).toBe(false);
    // `medium:program` is never derived from a note's words (it is the medium of every file with no other): the vitest note stays untriggered
    expect(nb.join('\n')).not.toMatch(/medium:program|nb-builder-vitest/);
    expect(nb.join('\n')).not.toContain('FOUNDER TEXT');
    // habits
    expect(details['v9-home-habits']).toEqual(expect.arrayContaining([
      '.paradigm/habits.yaml: remove explore-before-implement (1 copy of seed habits 9.0 deleted; the other lines are kept as written; overrides are not touched)',
      '.paradigm/habits/university-onboarded.habit: remove (a copy of the seed habit university-onboarded, which 9.0 deleted; moved to the backup)',
      'Kept, and since 9.0 a `block` habit can block at Stop: .paradigm/habits.yaml: my-own-habit',
      'Left: .paradigm/habits.yaml (ripple-before-modify is a habit 9.0 removed, but this copy was edited)',
    ]));
    expect(report.filesChanged).toEqual(expect.arrayContaining(['.paradigm/agents/builder.agent', '.paradigm/habits.yaml', '.paradigm/habits/university-onboarded.habit (removed)']));
    // what needs a person: the hand-written profile and the edited habit
    expect(report.worklist.byKind).toEqual({ 'agent-hand-edited': 1, 'habit-edited': 1 });
  });

  it('a home with all 68 shipped agents: the dry run groups the agent lines by kind of change, and --verbose keeps the file list', async () => {
    // every shipped template, in the 8.5 shape: the six of the default roster and the 62 benched ones
    const shipped = path.resolve(__dirname, '../../../templates/agents');
    const ids = fs.readdirSync(shipped).filter((f) => f.endsWith('.agent')).map((f) => f.slice(0, -'.agent'.length));
    expect(ids).toHaveLength(68);
    for (const id of ids) w(home, `.paradigm/agents/${id}.agent`, agent85(id, 'Nick').replace('benched: false\n', ''));
    const { report } = await migrateRoot(home, { scope: 'home', dryRun: true });
    const details = report.steps.find((s) => s.id === 'v9-home-agents')?.details ?? [];
    // no per-file line in the dry run: the 62 benched profiles are one line, the six default ones are a few more
    expect(details.filter((d) => /^\.paradigm\/agents\//.test(d))).toEqual([]);
    expect(details.length).toBeLessThanOrEqual(8);
    // the three example ids are the first three in directory order: the test checks their shape, not which three
    expect(details.filter((d) => /shipped agents off the default roster/.test(d))).toEqual([
      expect.stringMatching(/^62 shipped agents off the default roster: remove personality, expertise, transferable, contexts, behaviors; add tier, benched: true; e\.g\. [\w-]+, [\w-]+, [\w-]+$/),
    ]);
    // the exception of a file the person wrote is its own line, and the file list comes back with --verbose
    const verbose = (await migrateRoot(home, { scope: 'home', dryRun: true, verbose: true })).report;
    const vDetails = verbose.steps.find((s) => s.id === 'v9-home-agents')?.details ?? [];
    expect(vDetails.some((d) => d.startsWith('.paradigm/agents/a11y.agent:'))).toBe(true);
  });

  // @covers #migrate-v9-steps:second-apply-changes-nothing seen file
  it('apply backs up every file it replaces or removes, a second apply changes nothing, and 8.5-shaped readers still load the home', async () => {
    const before = treeHash(home);
    const originals = { builder: read(home, '.paradigm/agents/builder.agent'), habits: read(home, '.paradigm/habits.yaml'), founder: read(home, '.paradigm/notebooks/builder/nb-builder-founder.yaml') };
    const first = (await migrateRoot(home, { scope: 'home', apply: true })).report;
    expect(first.errors).toBe(0);
    expect(first.steps.map((s) => [s.id, s.status])).toEqual([['v9-home-agents', 'applied'], ['v9-home-habits', 'applied']]);

    // ── the backup: one folder, the files as they were, and it ignores itself in git ──
    expect(first.backups).toHaveLength(1);
    expect(first.backups[0]).toMatch(/^\.paradigm\/migrate-backup\/\d/);
    const backup = path.join(home, first.backups[0]);
    expect(read(backup, '.paradigm/agents/builder.agent')).toBe(originals.builder);
    expect(read(backup, '.paradigm/habits.yaml')).toBe(originals.habits);
    expect(fs.existsSync(path.join(backup, '.paradigm/habits/university-onboarded.habit'))).toBe(true);
    expect(read(home, '.paradigm/migrate-backup/.gitignore')).toContain('\n*\n');

    // ── agents: the 9.0 fields are there, the 8.x ones gone or emptied, the person's state kept ──
    const builder = yaml.load(read(home, '.paradigm/agents/builder.agent')) as Record<string, unknown>;
    expect(readRoleDefinition(builder)).toMatchObject({ id: 'builder', writes: 'source' });
    // the five 8.x fields are gone as whole blocks: no entry is left behind without its numbers
    for (const gone of ['personality', 'behaviors', 'expertise', 'transferable', 'contexts']) expect(builder, gone).not.toHaveProperty(gone);
    // id, role and permissions are what the integrity hash covers: never changed
    expect(builder).toMatchObject({ id: 'builder', nickname: 'Kit', role: 'Builder agent', benched: false, created: '2026-03-20T22:21:05.717Z', collaboration: { stance: 'supportive' } });
    // `tier.up_when` and `receipt_checked_by` are read by nothing and no longer written
    expect(builder.tier).toEqual({ floor: 'haiku' });
    expect(builder).not.toHaveProperty('receipt_checked_by');
    // a shipped agent off the roster: benched, given the tier of its bundled template, not deleted, not given a definition
    const advocate = yaml.load(read(home, '.paradigm/agents/advocate.agent')) as Record<string, unknown>;
    expect(advocate).toMatchObject({ id: 'advocate', role: 'Advocate agent', benched: true, tier: { floor: expect.stringMatching(/^(haiku|sonnet|opus|fable)$/) } });
    expect(advocate.tier).not.toHaveProperty('up_when');
    expect(advocate).not.toHaveProperty('expertise');
    expect(advocate).not.toHaveProperty('purpose');
    // never deleted, never rewritten: the hand-written profile and the one Paradigm does not ship
    expect(treeHash(home)['.paradigm/agents/reviewer.agent']).toBe(before['.paradigm/agents/reviewer.agent']);
    expect(treeHash(home)['.paradigm/agents/my-own.agent']).toBe(before['.paradigm/agents/my-own.agent']);

    // ── notebooks: the trigger is appended; every byte before it is the file as it was ──
    const founder = read(home, '.paradigm/notebooks/builder/nb-builder-founder.yaml');
    expect(founder).toBe(originals.founder);
    for (const untouched of ['.paradigm/notebooks/builder/nb-builder-external.yaml', '.paradigm/notebooks/builder/nb-builder-vague.yaml', '.paradigm/notebooks/advocate/nb-advocate-risk.yaml']) {
      expect(treeHash(home)[untouched]).toBe(before[untouched]);
    }

    // ── habits: the copy of the removed seed is gone, the comment and everything of the person's stays ──
    const habits = read(home, '.paradigm/habits.yaml');
    expect(habits).toContain('# my habits, with a comment that must survive');
    expect(habits).toContain('  # mine');
    expect(habits).not.toContain('explore-before-implement');
    expect(fs.existsSync(path.join(home, '.paradigm/habits/university-onboarded.habit'))).toBe(false);
    expect(treeHash(home)['.paradigm/habits/mem-stub.habit']).toBe(before['.paradigm/habits/mem-stub.habit']);

    // ── a second apply: nothing pending, no file changed, no backup made ──
    const after = treeHash(home);
    const second = (await migrateRoot(home, { scope: 'home', apply: true })).report;
    expect(second.pending).toBe(0);
    expect(second.steps).toEqual([]);
    expect(second.backups).toEqual([]);
    expect(second.filesChanged).toEqual([]);
    expect(treeHash(home)).toEqual(after);
    // ...and a forced re-run of every step finds nothing to do either
    for (const step of v9Steps.filter((s) => s.scope === 'home')) expect((await step.check(home)).needed, step.id).toBe(false);

    // ── the home rule: the previous release's loaders read the migrated home ──
    for (const id of ['builder', 'tester', 'advocate', 'my-own']) expect(load85Agent(home, id)).toMatchObject({ id });
    expect(load85Agent(home, 'reviewer')).toMatchObject({ id: 'reviewer', role: 'My own reviewer' });
    expect(load85Agent(home, 'builder')).toMatchObject({ role: 'Builder agent', nickname: 'Kit', attention: { threshold: 0.75 } });
    const notes = load85Notes(home, 'builder');
    expect(notes.map((n) => n.id)).toEqual(['nb-builder-external', 'nb-builder-founder', 'nb-builder-vague', 'nb-builder-vitest']);
    // the counters 8.5 reads and writes are still in the files
    expect(notes.find((n) => n.id === 'nb-builder-vitest')).toMatchObject({ appliedCount: 4, appliedAndBrokeCount: 1, confidence: 0.8, snippet: 'Use vi.spyOn for stdout.\n' });
    const h = load85Habits(home);
    expect(h.ids).toEqual(['my-own-habit', 'ripple-before-modify']);
    expect(h.overrides).toEqual({ 'verify-before-done': { enabled: false } });
    expect(h.files).toEqual(['mem-stub']);
  });

  it('prints the home path before anything else, and is a dry run without --apply', async () => {
    const before = treeHash(home);
    const lines: string[] = [];
    const write = process.stdout.write;
    const log = console.log;
    process.stdout.write = ((c: string | Uint8Array) => { lines.push(String(c)); return true; }) as typeof process.stdout.write;
    console.log = (...a: unknown[]) => { lines.push(`${a.join(' ')}\n`); };
    try {
      await migrateCommand({ home: true });
    } finally {
      process.stdout.write = write;
      console.log = log;
    }
    const text = lines.join('').replace(/\u001b\[[0-9;]*m/g, '');
    expect(text.split('\n')[0]).toBe(`Home steps read and write only ${path.join(home, '.paradigm')} (backups under ${path.join(home, '.paradigm/migrate-backup')}).`);
    expect(text).toContain('Dry run: nothing was written.');
    expect(text).toContain('Apply with: paradigm migrate --home --apply');
    expect(treeHash(home)).toEqual(before);
  });
});

describe('the fixture project, 8.5 shape (paradigm migrate)', () => {
  beforeEach(() => makeProject(root));

  // @covers #migrate-v9-steps:second-apply-changes-nothing seen file
  it('dry run, apply, second apply: the whole registry on an 8.5 project', async () => {
    const before = treeHash(root);
    const dry = (await migrateRoot(root, { dryRun: true })).report;
    expect(treeHash(root)).toEqual(before);
    const byId = Object.fromEntries(dry.steps.map((s) => [s.id, s]));
    expect(Object.keys(byId)).toEqual(expect.arrayContaining(['v9-config', 'v9-project-agents', 'v9-project-notebooks', 'v9-project-habits', 'v9-protocols', 'instruction-files', 'refresh-hooks', 'reindex']));
    expect(byId['v9-config'].details).toEqual([".paradigm/config.yaml: append paradigm_schema: '9.0' and 4 comment lines; no existing line changes; mediums is not added"]);
    expect(byId['v9-project-notebooks'].details).toEqual(expect.arrayContaining([
      '1 note: add a file trigger (a path the note names); e.g. nb-builder-cart',
      '1 note: add a symbol trigger (a symbol the note names); e.g. nb-tester-symbol',
    ]));
    expect(byId['v9-protocols'].details).toEqual([
      '.paradigm/protocols/add-cart-rule.protocol: becomes a project note for builder, trigger file:src/cart.ts (trigger_derived: true); the protocol file moves to the backup',
      '.paradigm/protocols/add-widget.protocol: left in place and listed for a person (its steps name no file or symbol that exists here)',
      '.paradigm/protocols/old-way.protocol: left in place and listed for a person (its status is broken)',
    ]);
    // home steps are never part of a project run: counted, not run
    expect(dry.steps.some((s) => s.id.startsWith('v9-home'))).toBe(false);

    const config = read(root, '.paradigm/config.yaml');
    const first = (await migrateRoot(root, { apply: true })).report;
    expect(first.errors).toBe(0);
    expect(first.steps.filter((s) => s.id.startsWith('v9-')).map((s) => [s.id, s.status])).toEqual([
      ['v9-config', 'applied'], ['v9-project-agents', 'applied'], ['v9-project-notebooks', 'applied'], ['v9-project-habits', 'applied'], ['v9-graduation', 'applied'], ['v9-protocols', 'applied'],
    ]);
    // config: appended only; `mediums` left absent
    const migrated = read(root, '.paradigm/config.yaml');
    expect(migrated.startsWith(config.replace(/\s*$/, ''))).toBe(true);
    expect(migrated.endsWith(V9_CONFIG_BLOCK)).toBe(true);
    expect(migrated).toContain('# a comment of mine');
    expect(yaml.load(read(root, '.paradigm/config.yaml'))).toMatchObject({ project: 'fixture', learning: { visibility: 'private' }, paradigm_schema: '9.0' });
    expect(yaml.load(read(root, '.paradigm/config.yaml'))).not.toHaveProperty('mediums');
    // the protocol became a note with that trigger; the original is in the backup, never just deleted
    expect(fs.existsSync(path.join(root, '.paradigm/protocols/add-cart-rule.protocol'))).toBe(false);
    expect(first.backups).toHaveLength(1);
    expect(read(path.join(root, first.backups[0]), '.paradigm/protocols/add-cart-rule.protocol')).toContain('id: P-add-cart-rule');
    const made = fs.readdirSync(path.join(root, '.paradigm/notebooks/builder')).filter((f) => f.includes('protocol'));
    expect(made).toHaveLength(1);
    const note = yaml.load(read(root, `.paradigm/notebooks/builder/${made[0]}`)) as Record<string, unknown>;
    expect(note).toMatchObject({ trigger: [{ file: 'src/cart.ts' }], trigger_derived: true, context: 'When the task is: Add a cart rule', provenance: { source: 'protocol' } });
    expect(String(note.snippet)).toContain('1. modify src/cart.ts: Add the rule beside the others.');
    // the two a person must decide are still there, and on the worklist
    expect(fs.existsSync(path.join(root, '.paradigm/protocols/add-widget.protocol'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.paradigm/protocols/old-way.protocol'))).toBe(true);
    expect(first.worklist.byKind['protocol-undecided']).toBe(2);
    // notes got their derived triggers
    expect(hasTrigger(yaml.load(read(root, '.paradigm/notebooks/builder/nb-builder-cart.yaml')) as never)).toBe(true);
    // the backup folder is not something git would add
    expect(git(root, 'status', '--porcelain', '--', '.paradigm/migrate-backup')).toBe('');

    const after = treeHash(root);
    const second = (await migrateRoot(root, { apply: true })).report;
    expect(second.steps).toEqual([]);
    expect(second.pending).toBe(0);
    expect(second.backups).toEqual([]);
    expect(second.filesChanged).toEqual([]);
    expect(treeHash(root)).toEqual(after);
  }, 120_000);
});

describe('the command line', () => {
  async function captured(fn: () => Promise<void>): Promise<string> {
    const lines: string[] = [];
    const write = process.stdout.write;
    const log = console.log;
    process.stdout.write = ((c: string | Uint8Array) => { lines.push(String(c)); return true; }) as typeof process.stdout.write;
    console.log = (...a: unknown[]) => { lines.push(`${a.join(' ')}\n`); };
    try { await fn(); } finally { process.stdout.write = write; console.log = log; }
    return lines.join('').replace(/\u001b\[[0-9;]*m/g, '');
  }

  it('a long file list is grouped by folder past 12 files; --verbose lists every file and --json still lists every file', async () => {
    const shipped = path.resolve(__dirname, '../../../templates/agents');
    const ids = fs.readdirSync(shipped).filter((f) => f.endsWith('.agent')).map((f) => f.slice(0, -'.agent'.length));
    for (const id of ids) w(home, `.paradigm/agents/${id}.agent`, agent85(id, 'Nick').replace('benched: false\n', ''));
    const text = await captured(() => migrateCommand({ home: true, dryRun: true }));
    // 68 files in one folder: one line with the count; no per-file line and no "and N more" cut-off
    expect(text).toContain('.paradigm/agents: 68 files');
    expect(text).not.toContain('.paradigm/agents/a11y.agent');
    expect(text).not.toMatch(/and \d+ more/);
    const verbose = await captured(() => migrateCommand({ home: true, dryRun: true, verbose: true }));
    expect(verbose).toContain('  .paradigm/agents/a11y.agent');
    expect(verbose).not.toContain('.paradigm/agents: 68 files');
    const asJson = await captured(() => migrateCommand({ home: true, dryRun: true, json: true }));
    expect(asJson).toContain('.paradigm/agents/a11y.agent');
    expect(asJson).toContain('.paradigm/agents/3d.agent');
  });

  it('--root names the one project to migrate, from any folder; a dry run there writes nothing', async () => {
    makeProject(root);
    const before = treeHash(root);
    const text = await captured(() => migrateCommand({ dryRun: true, root: [root] }));
    expect(process.cwd()).not.toBe(root);
    expect(text).toContain('Project: project');
    expect(text).toContain('v9-config');
    expect(text).toContain('Dry run: nothing was written.');
    expect(treeHash(root)).toEqual(before);
  }, 60_000);

  // @covers #migrate-all:round-trip seen output
  it('--all lists what it found before it opens any project, says the home is never written, and ends with a table', async () => {
    const repos = path.join(base, 'repos');
    for (const name of ['alpha', 'beta']) {
      w(path.join(repos, name), '.paradigm/config.yaml', `version: "2.0"\nproject: ${name}\n`);
      git(path.join(repos, name), 'init', '-q', '-b', 'main');
    }
    w(path.join(repos, 'gamma'), '.paradigm/config.yaml', 'project: [unclosed');
    makeHome(home);
    const homeBefore = treeHash(home);
    const text = await captured(() => migrateCommand({ all: true, root: [repos] }));
    const found = text.indexOf('paradigm migrate --all: 3 projects found');
    const table = text.indexOf('  Project');
    expect(found).toBe(0);
    expect(table).toBeGreaterThan(found);
    for (const name of ['alpha', 'beta', 'gamma']) expect(text.slice(0, table)).toContain(path.join(repos, name));
    expect(text).toContain(`The home (${path.join(home, '.paradigm')}) is checked and never written by --all.`);
    expect(text).toMatch(/~\/\.paradigm \(home\) .* not applied from --all: 2 pending\. Run: paradigm migrate --home/);
    expect(text).toMatch(/gamma .* skipped: \.paradigm\/config\.yaml could not be read/);
    expect(text).toContain('1 project skipped because the config could not be read: gamma.');
    expect(text).toContain('3 projects, 0 up to date, 2 with steps pending, 1 skipped.');
    expect(treeHash(home)).toEqual(homeBefore);
    // ...and with --apply the home is still exactly as it was
    await captured(() => migrateCommand({ all: true, apply: true, root: [repos] }));
    expect(treeHash(home)).toEqual(homeBefore);
    expect(fs.existsSync(path.join(repos, 'alpha', '.paradigm', 'migrate.yaml'))).toBe(true);
    expect(fs.readdirSync(path.join(repos, 'gamma', '.paradigm'))).toEqual(['config.yaml']);
    process.exitCode = undefined;
  }, 120_000);
});

describe('the hook installer\'s migration, run by paradigm migrate', () => {
  it('removes the two retired hook scripts Paradigm wrote and their settings entries; another tool\'s entry stays', async () => {
    makeProject(root);
    const retired = '#!/bin/sh\n# Paradigm Claude Code hook (8.x)\nexit 0\n';
    w(root, '.claude/hooks/paradigm-navigate-remind.sh', retired);
    w(root, '.claude/hooks/paradigm-prompt-gate.sh', retired);
    w(root, '.claude/hooks/paradigm-stop.sh', retired);
    w(root, '.claude/settings.json', JSON.stringify({
      hooks: {
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: '.claude/hooks/paradigm-prompt-gate.sh' }] }, { hooks: [{ type: 'command', command: 'other-tool prompt' }] }],
        PreToolUse: [{ matcher: 'Glob|Grep', hooks: [{ type: 'command', command: '.claude/hooks/paradigm-navigate-remind.sh' }] }],
        Stop: [{ hooks: [{ type: 'command', command: '.claude/hooks/paradigm-stop.sh' }] }],
      },
    }, null, 2));
    const dry = (await migrateRoot(root, { dryRun: true, only: ['refresh-hooks'] })).report;
    expect(dry.steps.map((x) => [x.id, x.status])).toEqual([['refresh-hooks', 'would-apply']]);
    // the installer's own account of what is out of date is shown
    expect(dry.steps[0].details).toEqual(expect.arrayContaining(['installer state: promptGateInSettings', 'installer state: navigateReminderInSettings']));
    expect(fs.existsSync(path.join(root, '.claude/hooks/paradigm-prompt-gate.sh'))).toBe(true);

    const applied = (await migrateRoot(root, { apply: true, only: ['refresh-hooks'] })).report;
    expect(applied.errors).toBe(0);
    expect(fs.existsSync(path.join(root, '.claude/hooks/paradigm-prompt-gate.sh'))).toBe(false);
    expect(fs.existsSync(path.join(root, '.claude/hooks/paradigm-navigate-remind.sh'))).toBe(false);
    const settings = read(root, '.claude/settings.json');
    expect(settings).not.toContain('paradigm-prompt-gate.sh');
    expect(settings).not.toContain('paradigm-navigate-remind.sh');
    expect(settings).toContain('other-tool prompt');
    expect((await migrateRoot(root, { apply: true, only: ['refresh-hooks'] })).report.steps).toEqual([]);
  }, 60_000);
});

describe('each 9.0 step alone', () => {
  it('v9-config leaves a config that does not parse exactly as it is', async () => {
    w(root, '.paradigm/config.yaml', 'version: [unclosed\n  project: {');
    const before = treeHash(root);
    const report = (await migrateRoot(root, { apply: true, registry: v9Steps })).report;
    expect(report.steps).toEqual([]);
    const { '.paradigm/migrate.yaml': _s, '.paradigm/.migrate-status': _c, ...rest } = treeHash(root);
    expect(rest).toEqual(before);
  });

  it('agents: a 9.0 definition is current; a profile with another id in the file is left; nothing is ever deleted', () => {
    const shipped = fs.readFileSync(path.resolve(__dirname, '../../../templates/agents/builder.agent'), 'utf8');
    expect(judgeAgentFile('builder', shipped).kind).toBe('current');
    expect(judgeAgentFile('builder', 'id: someone-else\npersonality: { style: x }\n')).toMatchObject({ kind: 'hand-written' });
    const reduced = judgeAgentFile('tester', agent85('tester', 'Tess'));
    expect(reduced.kind).toBe('reduce');
    if (reduced.kind === 'reduce') {
      expect(Object.keys(reduced.next).slice(0, 6)).toEqual(['id', 'nickname', 'role', 'description', 'version', 'purpose']);
      expect(reduced.next.version).toBe('9.0.0');
      expect(readRoleDefinition(reduced.next)?.writes).toBe('tests-only');
    }
    // id, role and permissions survive whatever the shipped definition says
    const guarded = judgeAgentFile('builder', agent85('builder', 'Kit').replace('role: Builder agent', 'role: My wording of the role\npermissions: { paths: [src] }'));
    expect(guarded.kind === 'reduce' && guarded.next).toMatchObject({ id: 'builder', role: 'My wording of the role', permissions: { paths: ['src'] } });
    // a shipped agent off the roster: tier from its bundled template; benched only when asked (the home)
    expect(bundledTierOf('advocate')).toEqual({ floor: expect.stringMatching(/^(haiku|sonnet|opus|fable)$/) });
    // a tier a person's file already has, `up_when` and all, is left as written
    const kept = judgeAgentFile('advocate', `${agent85('advocate', 'Jinx')}tier: { floor: opus, up_when: [needs-tier, my-own] }\n`, { bench: true });
    expect(kept.kind === 'reduce' && kept.next.tier).toEqual({ floor: 'opus', up_when: ['needs-tier', 'my-own'] });
    expect(bundledTierOf('no-such-agent')).toBeNull();
    const bench = judgeAgentFile('advocate', agent85('advocate', 'Jinx').replace('benched: false\n', ''), { bench: true });
    expect(bench.kind === 'reduce' && bench.next.benched).toBe(true);
    const noBench = judgeAgentFile('advocate', agent85('advocate', 'Jinx'));
    expect(noBench.kind === 'reduce' && noBench.next.benched).toBe(false);
    // already in the 9.0 shape and benched: nothing to do, so a second run writes nothing
    expect(bench.kind === 'reduce' && judgeAgentFile('advocate', yaml.dump(bench.next), { bench: true }).kind).toBe('current');
    // an agent Paradigm does not ship is the person's: untouched even with every 8.x field
    expect(judgeAgentFile('my-own', agent85('my-own', 'Mine'), { bench: true })).toEqual({ kind: 'custom' });
  });

  it('agents: an explicit `benched: false` is the person\'s choice and is kept; only a profile with no `benched` key gains `benched: true`', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v9-bench-count-'));
    try {
      w(dir, '.paradigm/agents/advocate.agent', agent85('advocate', 'Jinx'));
      w(dir, '.paradigm/agents/debugger.agent', agent85('debugger', 'Bug').replace('benched: false\n', ''));
      const { report } = await migrateRoot(dir, { scope: 'home', dryRun: true });
      const details = report.steps.find((s) => s.id === 'v9-home-agents')?.details ?? [];
      // only the profile with no key is benched: one grouped line, and the file list only with --verbose
      expect(details.filter((d) => /benched: true/.test(d))).toEqual(['1 shipped agent off the default roster: remove personality, expertise, transferable, contexts, behaviors; add tier, benched: true; e.g. debugger']);
      const verbose = (await migrateRoot(dir, { scope: 'home', dryRun: true, verbose: true })).report;
      const files = verbose.steps.find((s) => s.id === 'v9-home-agents')?.details ?? [];
      expect(files.find((d) => d.startsWith('.paradigm/agents/advocate.agent'))).not.toContain('benched');
      expect(files.find((d) => d.startsWith('.paradigm/agents/debugger.agent'))).toContain('add tier, benched: true');
      // the dry run says the person's choice is left alone
      expect(details).toContain('advocate: left active: you set benched: false');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    // the verdict itself keeps `benched: false` whatever the bench flag says
    const kept = judgeAgentFile('advocate', agent85('advocate', 'Jinx'), { bench: true });
    expect(kept.kind === 'reduce' && kept.next.benched).toBe(false);
    expect(kept.kind === 'reduce' && kept.replaced).not.toContain('benched');
  });

  // @keeps a person's own model value in a profile is never replaced by the shipped one
  it('agents: model comes from the shipped definition for the builder only, and only when the file has none', () => {
    for (const [id, nick] of [['builder', 'Kit']] as const) {
      const filled = judgeAgentFile(id, agent85(id, nick));
      expect(filled.kind === 'reduce' && filled.next.model).toBe('haiku');
      expect(filled.kind === 'reduce' && filled.added).toContain('model');
      const own = judgeAgentFile(id, `${agent85(id, nick)}model: opus\n`);
      expect(own.kind === 'reduce' && own.next.model).toBe('opus');
      expect(own.kind === 'reduce' && [...own.added, ...own.replaced]).not.toContain('model');
    }
    // the other five of the default roster ship no model: none is added. The tester is one of them: the measurement covered builder runs only.
    for (const [id, nick] of [['reviewer', 'Rev'], ['tester', 'Tess']] as const) {
      const none = judgeAgentFile(id, agent85(id, nick));
      expect(none.kind === 'reduce' && 'model' in none.next).toBe(false);
    }
    // an agent off the roster keeps what it has and gains none
    const bench = judgeAgentFile('advocate', agent85('advocate', 'Jinx'), { bench: true });
    expect(bench.kind === 'reduce' && 'model' in bench.next).toBe(false);
  });
  it('v9-graduation also moves Paradigm\'s own files out of .paradigm/.sessions (state lives in the machine home), leaving a link where it is', async () => {
    const victim = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v9-sessions-victim-')));
    fs.writeFileSync(path.join(victim, 'keep.txt'), 'kept\n');
    const dir = path.join(root, '.paradigm', '.sessions');
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, body] of [['s1.touched', 'src/a.ts\n'], ['s1.started', ''], ['relay-status', '2 1\n'], ['learn-paths', 'x\n'], ['s1.ag1.bc.src%a.ts', '']]) fs.writeFileSync(path.join(dir, n), body);
    fs.symlinkSync(path.join(victim, 'keep.txt'), path.join(dir, 'relay-noticed'));
    const dry = (await migrateRoot(root, { dryRun: true, registry: v9Steps, only: ['v9-graduation'] })).report;
    expect(JSON.stringify(dry)).toContain('.paradigm/.sessions/: remove 5 files');
    expect(fs.readdirSync(dir)).toHaveLength(6);
    await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-graduation'] });
    expect(fs.readdirSync(dir)).toEqual(['relay-noticed']);
    expect(fs.lstatSync(path.join(dir, 'relay-noticed')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(victim, 'keep.txt'), 'utf8')).toBe('kept\n');
    fs.rmSync(victim, { recursive: true, force: true });
  });

  it('v9-graduation moves the 8.x graduation files to the backup and leaves the config override as written', async () => {
    w(root, '.paradigm/config.yaml', 'version: "2.0"\nproject: fixture\nparadigm_schema: "9.0"\nenforcement:\n  checks:\n    graduation-tracking: block\n');
    w(root, '.paradigm/graduation.yaml', 'graduated:\n  - explore-before-implement\n');
    w(root, '.paradigm/.graduation-failures/sess-1', 'x\n');
    const config = read(root, '.paradigm/config.yaml');
    const dry = (await migrateRoot(root, { dryRun: true, registry: v9Steps, only: ['v9-graduation'] })).report;
    expect(dry.steps[0].details).toEqual([
      '.paradigm/graduation.yaml: remove (habit graduation was removed in 9.0 and nothing reads this; moved to the backup)',
      '.paradigm/.graduation-failures/sess-1: remove (habit graduation was removed in 9.0 and nothing reads this; moved to the backup)',
      '.paradigm/config.yaml: enforcement.checks.graduation-tracking names a check 9.0 removed; it is ignored and left as written (delete the line when you like)',
    ]);
    expect(fs.existsSync(path.join(root, '.paradigm/graduation.yaml'))).toBe(true);
    const applied = (await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-graduation'] })).report;
    expect(applied.steps.map((x) => [x.id, x.status])).toEqual([['v9-graduation', 'applied']]);
    expect(fs.existsSync(path.join(root, '.paradigm/graduation.yaml'))).toBe(false);
    expect(fs.existsSync(path.join(root, '.paradigm/.graduation-failures'))).toBe(false);
    expect(read(path.join(root, applied.backups[0]), '.paradigm/graduation.yaml')).toContain('explore-before-implement');
    expect(read(path.join(root, applied.backups[0]), '.paradigm/.graduation-failures/sess-1')).toBe('x\n');
    expect(read(root, '.paradigm/config.yaml')).toBe(config);
    const again = (await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-graduation'] })).report;
    expect(again.steps).toEqual([]);
    expect(again.backups).toEqual([]);
  });

  it('habits: a removed seed is a copy only when its text is the shipped text; the cut keeps the other lines', () => {
    expect(REMOVED_SEED_HABIT_IDS).toContain('explore-before-implement');
    const doc = yaml.load(habitsYaml85) as { habits: unknown[] };
    expect(doc.habits.map(removedSeedState)).toEqual(['shipped-copy', 'not-removed', 'edited']);
    const cut = cutHabitItems(habitsYaml85, new Set([0]));
    expect(cut).toContain('# my habits, with a comment that must survive');
    expect((yaml.load(cut as string) as { habits: Array<{ id: string }> }).habits.map((h) => h.id)).toEqual(['my-own-habit', 'ripple-before-modify']);
    // not a block list: the caller re-dumps instead
    expect(cutHabitItems('habits: [{id: a}]\n', new Set([0]))).toBeNull();
  });
});

describe('hostile fixtures', () => {
  it('a symlinked .paradigm is refused: nothing is read through it and nothing is written', async () => {
    const elsewhere = path.join(base, 'elsewhere');
    makeProject(root);
    fs.renameSync(path.join(root, '.paradigm'), elsewhere);
    fs.symlinkSync(elsewhere, path.join(root, '.paradigm'), 'dir');
    const before = treeHash(elsewhere);
    expect(paradigmDirProblem(root)).toMatch(/^\.paradigm is a symbolic link/);
    for (const options of [{ dryRun: true }, { apply: true }]) {
      const report = (await migrateRoot(root, options)).report;
      expect(report.refused).toMatch(/^\.paradigm is a symbolic link/);
      expect(report.steps).toEqual([]);
    }
    expect(treeHash(elsewhere)).toEqual(before);
    // the same for a home whose .paradigm points away
    fs.symlinkSync(elsewhere, path.join(home, '.paradigm'), 'dir');
    expect((await migrateRoot(home, { scope: 'home', apply: true })).report.refused).toMatch(/symbolic link/);
    expect(treeHash(elsewhere)).toEqual(before);
  });

  it('a link inside the folder is never followed: an agent file and a notebook that point outside are left, and the target is untouched', async () => {
    makeHome(home);
    const outside = path.join(base, 'outside');
    w(outside, 'secret.agent', agent85('builder', 'Kit'));
    w(outside, 'notes/nb-builder-outside.yaml', note85('nb-builder-outside', 'Writing vitest tests', 'Outside the home.'));
    fs.rmSync(path.join(home, '.paradigm/agents/builder.agent'));
    fs.symlinkSync(path.join(outside, 'secret.agent'), path.join(home, '.paradigm/agents/builder.agent'));
    fs.rmSync(path.join(home, '.paradigm/notebooks/builder'), { recursive: true });
    fs.symlinkSync(path.join(outside, 'notes'), path.join(home, '.paradigm/notebooks/builder'), 'dir');
    const before = treeHash(outside);
    const report = (await migrateRoot(home, { scope: 'home', apply: true })).report;
    expect(report.errors).toBe(0);
    expect(treeHash(outside)).toEqual(before);
    expect(report.filesLeft).toContain('.paradigm/agents/builder.agent');
    expect(fs.lstatSync(path.join(home, '.paradigm/agents/builder.agent')).isSymbolicLink()).toBe(true);
    expect(boundedPath(home, '.paradigm/notebooks/builder/nb-builder-outside.yaml')).toBeNull();
    expect(() => atomicWrite(home, '.paradigm/notebooks/builder/x.yaml', 'x')).toThrow(/outside/);
  });

  it('9.0.1 takes back the keyword triggers 9.0.0 derived: a home note is untriggered again, a project note keeps rendered and access, and a second apply changes nothing', async () => {
    const appended = (base: string, trigger: unknown[]): string => `${base.replace(/\n*$/, '')}\n${yaml.dump({ trigger, trigger_derived: true }, { lineWidth: 120, noRefs: true, sortKeys: false })}`;
    const homeBase = note85('nb-builder-kw-home', 'Styling a react component with tailwind css', 'Keep the spacing on the scale.');
    w(home, '.paradigm/notebooks/builder/nb-builder-kw-home.yaml', appended(homeBase, [{ medium: 'rendered' }]));
    const pathBase = note85('nb-builder-path', 'When the cart changes', 'See src/cart.ts.');
    w(home, '.paradigm/notebooks/builder/nb-builder-path.yaml', appended(pathBase, [{ file: 'src/cart.ts' }]));
    const handBase = note85('nb-builder-hand', 'Styling a react component with tailwind css', 'Written by hand.');
    w(home, '.paradigm/notebooks/builder/nb-builder-hand.yaml', `${handBase}trigger:\n  - medium: rendered\n`);
    const before = { kw: read(home, '.paradigm/notebooks/builder/nb-builder-kw-home.yaml'), path: read(home, '.paradigm/notebooks/builder/nb-builder-path.yaml'), hand: read(home, '.paradigm/notebooks/builder/nb-builder-hand.yaml') };
    const dry = (await migrateRoot(home, { scope: 'home', dryRun: true, only: ['v9-0-1-home-notebook-triggers'] })).report;
    expect(dry.steps[0].details).toEqual(['1 note: remove a keyword trigger 9.0.0 derived (the note is untriggered again); e.g. nb-builder-kw-home']);
    const dryVerbose = (await migrateRoot(home, { scope: 'home', dryRun: true, verbose: true, only: ['v9-0-1-home-notebook-triggers'] })).report;
    expect(dryVerbose.steps[0].details).toContain('.paradigm/notebooks/builder/nb-builder-kw-home.yaml: remove trigger medium:rendered and trigger_derived: true (a keyword 9.0.0 derived, which 9.0.1 does not derive here); the note is untriggered again');
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-kw-home.yaml')).toBe(before.kw);
    const first = (await migrateRoot(home, { scope: 'home', apply: true, only: ['v9-0-1-home-notebook-triggers'] })).report;
    expect(first.errors).toBe(0);
    expect(first.backups).toHaveLength(1);
    expect(read(path.join(home, first.backups[0]), '.paradigm/notebooks/builder/nb-builder-kw-home.yaml')).toBe(before.kw);
    // exact: the note is the one 9.0.0 read, its appended trigger lines gone
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-kw-home.yaml')).toBe(homeBase);
    // a path trigger and a hand-written trigger are never touched
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-path.yaml')).toBe(before.path);
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-hand.yaml')).toBe(before.hand);
    const second = (await migrateRoot(home, { scope: 'home', apply: true, only: ['v9-0-1-home-notebook-triggers'] })).report;
    expect(second.filesChanged).toEqual([]);
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-kw-home.yaml')).toBe(homeBase);
  });

  it('9.0.1 in a project keeps a derived rendered or access trigger and removes any other derived keyword trigger', async () => {
    const appended = (base: string, trigger: unknown[]): string => `${base.replace(/\n*$/, '')}\n${yaml.dump({ trigger, trigger_derived: true }, { lineWidth: 120, noRefs: true, sortKeys: false })}`;
    const css = note85('nb-builder-css', 'Styling a react component with tailwind css', 'Keep the spacing.');
    const sql = note85('nb-builder-sql', 'When the schema migration runs', 'Index the column first.');
    w(root, '.paradigm/notebooks/builder/nb-builder-css.yaml', appended(css, [{ medium: 'rendered' }]));
    w(root, '.paradigm/notebooks/builder/nb-builder-sql.yaml', appended(sql, [{ medium: 'record' }]));
    const report = (await migrateRoot(root, { scope: 'project', apply: true, only: ['v9-0-1-project-notebook-triggers'] })).report;
    expect(report.errors).toBe(0);
    expect(read(root, '.paradigm/notebooks/builder/nb-builder-css.yaml')).toBe(appended(css, [{ medium: 'rendered' }]));
    expect(read(root, '.paradigm/notebooks/builder/nb-builder-sql.yaml')).toBe(sql);
  });

  it('9.0.1 never takes back a note with more than one trigger, even when every item is a medium', async () => {
    const appendedTwo = (text: string): string => `${text.replace(/\n*$/, '')}\n${yaml.dump({ trigger: [{ medium: 'rendered' }, { medium: 'record' }], trigger_derived: true }, { lineWidth: 120, noRefs: true, sortKeys: false })}`;
    const two = note85('nb-builder-two-mediums', 'Styling a react component with tailwind css', 'Both kinds.');
    w(home, '.paradigm/notebooks/builder/nb-builder-two-mediums.yaml', appendedTwo(two));
    const before = read(home, '.paradigm/notebooks/builder/nb-builder-two-mediums.yaml');
    const report = (await migrateRoot(home, { scope: 'home', apply: true, only: ['v9-0-1-home-notebook-triggers'] })).report;
    expect(report.filesChanged).not.toContain('.paradigm/notebooks/builder/nb-builder-two-mediums.yaml');
    expect(read(home, '.paradigm/notebooks/builder/nb-builder-two-mediums.yaml')).toBe(before);
  });

  it('a 5 MB notebook entry is left, not read into a rewrite', async () => {
    makeProject(root);
    // its path names a file of the project, so the step would derive a trigger and rewrite it if it could be read
    const big = note85('nb-builder-big', 'Changing the cart', `Read src/cart.ts first. ${'x'.repeat(5 * 1024 * 1024)}`);
    w(root, '.paradigm/notebooks/builder/nb-builder-big.yaml', big);
    expect(readDataFile(root, '.paradigm/notebooks/builder/nb-builder-big.yaml')).toMatchObject({ ok: false, reason: 'too-large' });
    const report = (await migrateRoot(root, { scope: 'project', apply: true, only: ['v9-project-notebooks'] })).report;
    expect(report.errors).toBe(0);
    expect(report.filesLeft).toContain('.paradigm/notebooks/builder/nb-builder-big.yaml');
    expect(read(root, '.paradigm/notebooks/builder/nb-builder-big.yaml')).toBe(big);
    // the ordinary note beside it was still migrated
    expect(read(root, '.paradigm/notebooks/builder/nb-builder-cart.yaml')).toContain('trigger_derived: true');
  }, 60_000);

  it('an agent file with YAML anchors is left, and an alias bomb is refused before anything expands it', async () => {
    const anchored = agent85('builder', 'Kit').replace('personality:\n  style: rapid', 'personality: &p\n  style: rapid').replace('contexts: {}', 'contexts: {}\ncopy: *p');
    expect(judgeAgentFile('builder', anchored)).toMatchObject({ kind: 'unreadable', why: expect.stringContaining('anchors') });
    const bomb = ['a: &a [x, x, x, x, x, x, x, x, x, x]', ...'bcdefgh'.split('').map((c, i) => `${c}: &${c} [${Array(10).fill(`*${'abcdefgh'[i]}`).join(', ')}]`), 'id: builder', 'personality: *h'].join('\n');
    expect(bomb.length).toBeLessThan(700);
    const parsed = loadYamlData(bomb);
    expect(parsed).toMatchObject({ ok: false, says: expect.stringContaining('expands to more than') });
    expect(countNodes(yaml.load(bomb))).toBe(YAML_NODE_MAX + 1);
    w(home, '.paradigm/agents/builder.agent', bomb);
    w(home, '.paradigm/agents/tester.agent', anchored.replace('id: builder', 'id: tester'));
    const before = treeHash(home);
    const { report, worklist } = await migrateRoot(home, { scope: 'home', apply: true });
    expect(report.errors).toBe(0);
    expect(report.steps).toEqual([]);
    expect(worklist.map((i) => [i.kind, i.target])).toEqual([['agent-unreadable', '.paradigm/agents/builder.agent'], ['agent-unreadable', '.paradigm/agents/tester.agent']]);
    const { '.paradigm/migrate.yaml': _s, ...rest } = treeHash(home);
    expect(rest).toEqual(before);
  });

  it('a protocol naming ../../ makes no trigger, reads nothing outside, and is listed for a person', async () => {
    makeProject(root);
    w(base, 'secret.ts', 'export const secret = 1;\n');
    const hostile = 'id: P-escape\nname: Escape\ndescription: climbs out\nexemplar: ../../secret.ts\nsteps:\n  - action: modify\n    target: ../secret.ts\n  - action: modify\n    target: /etc/passwd\n  - action: create\n    target: src/../../secret.ts\n    template_from: ../../../../etc/hosts\nstatus: active\n';
    w(root, '.paradigm/protocols/escape.protocol', hostile);
    const env = { files: ['src/cart.ts', '../secret.ts', '../../secret.ts'], index: { bySymbol: new Map() } } as never;
    // even if a file list were to hold such a path, it is never a trigger
    expect(judgeProtocol(hostile, env)).toEqual({ left: 'its steps name no file or symbol that exists here' });
    const report = (await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-protocols'] })).report;
    expect(report.errors).toBe(0);
    expect(read(root, '.paradigm/protocols/escape.protocol')).toBe(hostile);
    expect(read(base, 'secret.ts')).toBe('export const secret = 1;\n');
    expect(fs.readdirSync(base).sort()).toEqual(['home', 'project', 'secret.ts']);
    // a protocol file that is itself a link out of the project is not read
    fs.symlinkSync(path.join(base, 'secret.ts'), path.join(root, '.paradigm/protocols/linked.protocol'));
    const again = await migrateRoot(root, { dryRun: true, registry: v9Steps, only: ['v9-protocols'] });
    expect(again.report.errors).toBe(0);
  }, 60_000);

  // Keeps: a protocol that could not be moved to the backup is still a protocol: the note made from it is taken back, so a second run does not convert it again beside the first (review N4)
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a protocol that cannot be removed after its note was written leaves no note behind', async () => {
    makeProject(root);
    const protocols = path.join(root, '.paradigm', 'protocols');
    const notes = (): string[] => {
      const dir = path.join(root, '.paradigm', 'notebooks');
      const out: string[] = [];
      if (!fs.existsSync(dir)) return out;
      for (const agent of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, agent))) if (fs.readFileSync(path.join(dir, agent, f), 'utf8').includes('source: protocol')) out.push(`${agent}/${f}`);
      return out.sort();
    };
    const before = notes();
    // the folder is read-only: the protocol's backup is written (elsewhere), its removal fails
    fs.chmodSync(protocols, 0o555);
    try {
      const report = (await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-protocols'] })).report;
      expect(report.errors).toBe(0);
    } finally {
      fs.chmodSync(protocols, 0o755);
    }
    expect(fs.existsSync(path.join(protocols, 'add-cart-rule.protocol'))).toBe(true);
    // before the fix one note was left here, and the next run wrote the protocol's note again
    expect(notes()).toEqual(before);
    // with the folder writable the same step converts it, once
    await migrateRoot(root, { apply: true, registry: v9Steps, only: ['v9-protocols'] });
    expect(fs.existsSync(path.join(protocols, 'add-cart-rule.protocol'))).toBe(false);
    expect(notes().length).toBe(before.length + 1);
  }, 60_000);

  it('a backup never overwrites: the first copy of a file in a run is the one kept', () => {
    w(root, '.paradigm/config.yaml', 'first\n');
    const dir = path.join(root, '.paradigm/migrate-backup/run-1');
    const dest = backupOnce(dir, root, '.paradigm/config.yaml');
    w(root, '.paradigm/config.yaml', 'second\n');
    expect(backupOnce(dir, root, '.paradigm/config.yaml')).toBe(dest);
    expect(fs.readFileSync(dest as string, 'utf8')).toBe('first\n');
    // a path that climbs out is never backed up or read
    expect(backupOnce(dir, root, '../home/.paradigm/x')).toBeNull();
    expect(readDataFile(root, '../../etc/passwd')).toMatchObject({ ok: false, reason: 'outside' });
  });
});
